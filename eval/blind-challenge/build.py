import json, sys, glob, os, collections
repo='.'
ing={x['name']:x for x in json.load(open(f'{repo}/data/ingredients.json'))}
cnt={x['name']:x for x in json.load(open(f'{repo}/data/count-units.json'))}
ML={'cup':236.588,'tablespoon':14.787,'teaspoon':4.929,'stick':118.294,'fluid_ounce':29.574,'liter':1000,'milliliter':1,'pint':473.176,'quart':946.353,'gallon':3785.41}
G={'gram':1,'kilogram':1000,'ounce':28.349523125,'pound':453.59237}
out=[];errs=[]
for f in sorted(glob.glob('eval/blind-challenge/raw/*.jsonl')):
  src=os.path.basename(f).split('.')[0]
  for i,l in enumerate(open(f)):
    if not l.strip(): continue
    r=json.loads(l); name=r['ingredient']; parts=r['parts']
    def err(m): errs.append(f'{src}:{i+1}: {m}: {r["input"]}')
    if not parts: err('no parts'); continue
    units={p['unit'] for p in parts}
    kinds={'v' if u in ML else 'w' if u in G else 'e' if u=='each' else '?' for u in units}
    if '?' in kinds or len(kinds)>1: err(f'bad units {units}'); continue
    k=kinds.pop(); u0=parts[0]['unit']
    if k=='v': q=sum(p['quantity']*ML[p['unit']] for p in parts)/ML[u0]
    elif k=='w': q=sum(p['quantity']*G[p['unit']] for p in parts)/G[u0]
    else: q=sum(p['quantity'] for p in parts)
    grams=None
    if name is not None:
      if name in ing and ing[name]['gPerMl'] is not None:
        if k=='e': err('each on volume ingredient'); continue
        grams=q*ML[u0]*ing[name]['gPerMl'] if k=='v' else q*G[u0]
      elif name in ing or name in cnt:
        each=(ing.get(name) or cnt.get(name))['gramsEach']
        if k=='e': grams=q*each
        elif k=='w': grams=q*G[u0]
        else: err('volume on count item'); continue
      else: err('unknown ingredient'); continue
    else:
      if k=='w': err('null ingredient with weight unit'); continue
    out.append({'input':r['input'],'quantity':round(q,4),'unit':u0,'ingredient':name,'grams':None if grams is None else round(grams,2),'tags':r.get('tags',[]),'source':src})
print(len(out),'rows;',len(errs),'errors',file=sys.stderr)
for e in errs: print(e,file=sys.stderr)
c=collections.Counter(r['input'].strip().lower() for r in out)
for k,v in c.items():
  if v>1: print('DUP',k,file=sys.stderr)
print(collections.Counter(r['source'] for r in out),file=sys.stderr)
print('null',sum(r['ingredient'] is None for r in out),'distinct ing',len({r['ingredient'] for r in out}),file=sys.stderr)
with open(sys.argv[1],'w') as f:
  for r in out: f.write(json.dumps(r,ensure_ascii=False)+'\n')
