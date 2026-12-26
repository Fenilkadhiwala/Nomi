"""Build Nomi's US catalog from three Kaggle CC0 Walmart snapshots."""
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation
import csv, io, json, re, sys, zipfile, html
from pathlib import Path

data = Path(__file__).resolve().parents[1] / "data"
src = Path(sys.argv[1])
photos = {p['source'].split('/')[-1]:p['image_url'] for p in json.loads((data/'product-photos.json').read_text()) if 'walmart.com/ip/' in p['source']}
categories = {'Bakery & Bread':'bakery','Dairy & Eggs':'dairy','Fresh Produce':'produce','Meat & Seafood':'meat & seafood','Breakfast & Cereal':'breakfast','Household Essentials':'household','Personal Care':'personal care'}
unit = re.compile(r'(?i)(?<![\d.])(?:\d+(?:\.\d+)?\s*(?:x|[-–]|to)\s*)?\d+(?:[.,]\d+|/\d+)?\s*(?:fl\.?\s*)?(?:oz|ounces?|lbs?|pounds?|gal(?:lons?)?|qt|quarts?|pints?|ml|liters?|ct|counts?|packs?|pk|pieces?|sheets?|rolls?|bags?|bars?|bottles?|cans?|pods?|cups?|slices?|g|kg|l)\b\.?|\bpack of \d+\b|\bper lb\b|\beach$')
def clean(s):
    return ' '.join(html.unescape(s or '').replace('ï¿½','').replace('�','').replace('\x00','').split()).strip(' ,')
def words(s):
    return ' '.join(re.findall('[a-z0-9%]+',s.lower().replace("'","").replace('’','')))
def rows(filename):
    with zipfile.ZipFile(src/filename) as z, z.open(z.namelist()[0]) as stream:
        yield from csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig',errors='replace',newline=''))
def cents(s):
    try:
        p=Decimal(s.strip('$ '))*100
        if p.is_finite() and p==int(p) and 0<p<=99999:return int(p)
    except (InvalidOperation, ValueError,AttributeError):pass

products={}
stores=defaultdict(dict)
for r in rows('b.zip'):
    sku=r['SKU']
    price=cents(r['PRICE_CURRENT']) or cents(r['PRICE_RETAIL'])
    if not price or not sku.isdigit() or r['DEPARTMENT']=='Alcohol':continue
    stores[sku][r['SHIPPING_LOCATION']]=price
    dept=r['DEPARTMENT']
    aisle=r['SUBCATEGORY'] or r['CATEGORY']
    if aisle in ['Fresh Fruits','Fresh Vegetables','Fresh Herbs'] or r['BRAND']=='PRODUCE UNBRANDED':dept='Fresh Produce'
    if sku not in products or dept in ('Fresh Produce','Bakery & Bread','Coffee','Dairy & Eggs'):
        products[sku]=(r['PRODUCT_NAME'],r['BRAND'],dept,aisle,r['RunDate'][:10],price)
for filename in ['walmart-product-details-2020.zip','walmart-product-data-2019.zip']:
    for r in rows(filename):
        path=r['Category'].split(' | ')
        dept=path[0]
        if dept not in ('Food','Household Essentials','Personal Care','Pets','Baby'):continue
        if dept=='Baby' and path[1:2] not in (['Diapering'],['Feeding']):continue
        if dept=='Household Essentials' and 'Pest Control' in path:continue
        sku=r['Product Url'].split('?')[0].rstrip('/').split('/')[-1]
        price=cents(r['Sale Price']) or cents(r['List Price'])
        if not price or not sku.isdigit():continue
        products.setdefault(sku,(r['Product Name'],r['Brand'],dept,path[-1],r['Crawl Timestamp'][:10],price))

seen=set()
out=[]
for sku,(title,brand,dept,aisle,date,price) in products.items():
    # Pick an observed price at the lower median across distinct ZIP codes.
    if sku in stores:
        prices=sorted(stores[sku].values())
        price=prices[(len(prices)-1)//2]
    name,brand=clean(title),clean(brand)
    if not name or not re.search('[a-zA-Z]',name):continue
    if words(brand) in ('unbranded','produce unbranded','na','none','unknown','no brand','not available','null'):brand=''
    if brand and name.lower().startswith(brand.lower()+' '):name=name[len(brand):].strip(' ,-') or name
    sizes=list(unit.finditer(name))
    pack=''
    if sizes:
        last=sizes[-1]
        pack=last.group().strip('.')
        if len(sizes)>1 and not name[sizes[-2].end():last.start()].strip(' ,(-/'):
            last=sizes[-2]
            pack=name[last.start():sizes[-1].end()].strip('.')
        if not name[sizes[-1].end():].strip('. )') and name[:last.start()].strip(' ,(-'):
            name=name[:last.start()].rstrip(' ,(-')
    cat=categories.get(dept,dept.lower())
    if dept=='Food':cat='pantry'
    if re.search(r'\b(?:wine|vodka|whiskey|whisky|bourbon|tequila|beer|rum)\b',title,re.I) and not re.search(r'vinegar|sauce|root beer|ginger beer|seasoning|flavor|batter|extract|cooking',title,re.I):continue
    # Keep qualifiers such as Frozen in the title, and avoid duplicating the
    # amount in clients which render name and pack size together.
    if pack and pack in name:
        tail=name.split(pack,1)[1].strip(' ,.)')
        if tail.lower() in ('bag','loaf','bottle','box','jar','can','bottles','container','carton','tub','pouch','tray','package','frozen','(frozen',''):
            prefix=name.split(pack,1)[0].rstrip(' .,(/-')
            if prefix:
                name=prefix
                if 'frozen' in tail.lower():name+=' (Frozen)'
                elif tail:pack+=' '+tail
    if pack and '(' in pack and ')' not in pack:pack+=')'
    if not pack:
        match=re.search(r'(?i)(half gallon|per pound|per lb|each|gallon)$',name)
        if match and match.start()>2:
            pack=match.group()
            name=name[:match.start()].strip(' ,')
    name=name.strip(' |,-')
    if not name:continue
    if cat=='breakfast' and re.search(r'\bbread\b',name,re.I):cat='bakery'
    if cat=='beverages' and re.search(r'\bcoffee\b',name,re.I):cat='coffee'
    key=re.sub(r'(?<=\d) (?=oz|fl|lb|ct|ml|g\b)','',words(brand+' '+name+' '+pack))
    if not key or key in seen:continue
    seen.add(key)
    tokens=words(re.sub(r'(\d)([a-zA-Z])',r'\1 \2',brand+' '+name+' '+pack)).split()
    keys=[words(name),words(brand),words(aisle),cat,key,*tokens]
    for t in tokens:
        if t.endswith('oes'):keys.append(t[:-2])
        elif t.endswith('ies'):keys.append(t[:-3]+'y')
        elif t.endswith('s') and len(t)>3 and not t.endswith(('ss','us','is')):keys.append(t[:-1])
        elif t in ['onion','egg','apple','banana','lemon','avocado','carrot','pepper','lime','mushroom','cucumber']:keys.append(t+'s')
        elif t in ['potato','tomato']:keys.append(t+'es')
    if cat=='produce' and 'roma' in tokens and 'tomatoes' in tokens:keys.append('roma tomato')
    keys=list(dict.fromkeys(k for k in keys if k and k not in ('the','and','with','of','a','in','for')))
    out.append([sku,name,brand,cat,pack,price,photos.get(sku,''),json.dumps(keys,ensure_ascii=False,separators=(',',':')),date,'https://www.walmart.com/ip/'+sku,clean(aisle)])
with (data/'us-groceries.csv').open('w',newline='') as f:
    w=csv.writer(f,lineterminator='\n')
    w.writerow('sku name brand category pack_size price_cents image_url keywords price_date product_url aisle'.split())
    w.writerows(out)
print(len(out),Counter(r[3] for r in out),Counter(r[8][:4] for r in out))
print('Brands, sizes, matched photos:',[sum(bool(r[i]) for r in out) for i in [2,4,6]])
