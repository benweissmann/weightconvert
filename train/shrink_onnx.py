"""Shrink an exported encoder for download without losing accuracy.

Embedding tables become int8 (dynamic quantization of Gather only), and every
other large float32 weight is stored as float16 with a Cast back to float32, so
the browser downloads about a third of the fp32 size but computes in fp32.
Full int8 (MatMul included) cost 2-3 points of accuracy on ettin-32m; this does not.

  python train/shrink_onnx.py model.onnx model.small.onnx
"""
import sys
import tempfile

import numpy as np
import onnx
from onnx import helper, numpy_helper
from onnxruntime.quantization import QuantType, quantize_dynamic


def weights_to_fp16(model, min_elems=1024):
    g = model.graph
    casts = []
    seen = set()
    for init in list(g.initializer):
        if init.name in seen:  # some exporters repeat an initializer; keep one
            g.initializer.remove(init)
            continue
        seen.add(init.name)
        a = numpy_helper.to_array(init)
        if a.dtype != np.float32 or a.size < min_elems:
            continue
        name = init.name
        init.CopyFrom(numpy_helper.from_array(a.astype(np.float16), name + "__fp16"))
        casts.append(helper.make_node("Cast", [name + "__fp16"], [name], to=onnx.TensorProto.FLOAT,
                                      name=name + "__cast"))
    for i, n in enumerate(casts):
        g.node.insert(i, n)
    return model


def main(src, dst):
    with tempfile.NamedTemporaryFile(suffix=".onnx") as tmp:
        quantize_dynamic(src, tmp.name, weight_type=QuantType.QInt8, op_types_to_quantize=["Gather"])
        m = weights_to_fp16(onnx.load(tmp.name))
    onnx.checker.check_model(m)
    onnx.save(m, dst)


if __name__ == "__main__":
    main(*sys.argv[1:3])
