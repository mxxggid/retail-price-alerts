"""Local price lists. Revisions are independent of directory history."""
import base64
import io
import json
import re
import zipfile
from decimal import Decimal
from openpyxl import load_workbook

FIELDS = dict(category='商品类别',tier='定位',code='商品代码',name='商品名称',
              unit='销售单位',price='零售价',rate='价格波动')

def require(ok, message):
    if not ok:
        raise ValueError(message)

def fmt(d):
    s=format(d,'f')
    return s.rstrip('0').rstrip('.') if '.' in s else s

def numeric(value, label):
    raw=str(value).strip()
    require(re.fullmatch(r'(?:\d{1,12}(?:\.\d{0,8})?|\.\d{1,8})',raw),label+'须为非负数字（最多 8 位小数）')
    return Decimal(raw)

def amount(d):
    s=fmt(d)
    if '.' not in s: return s+'.00'
    return s+'0' if len(s.split('.')[1])==1 else s

def product(raw,excel=False):
    item={k:str(raw.get(k,'') if raw.get(k) is not None else '').strip() for k in FIELDS}
    for k,v in item.items():
        require(k=='tier' or v,FIELDS[k]+'为空，请补齐或在 Excel 重算公式并保存')
        require(len(v)<=200 and not v.startswith('='),FIELDS[k]+'格式不正确')
    require(not re.search(r'\s',item['code']),'商品代码中不能含空格')
    price=numeric(item['price'],'零售价')
    require(price>0,'零售价须大于零')
    text=item['rate'].replace('％','%')
    rate=numeric(text.removesuffix('%'),'价格波动')
    if excel and not text.endswith('%') and rate<=1:
        rate*=100
    require(rate<=100,'价格波动超出 0% 至 100%，请核对百分比')
    item.update(price=amount(price),rate=fmt(rate),cap=amount(price*(1+rate/100)),
                reviewed=False,edited=not excel)
    return item

def parse(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        require(sum(i.file_size for i in z.infolist())<40000000,'解压后文件过大')
    wb=load_workbook(io.BytesIO(data),read_only=True,data_only=True,keep_links=False)
    try:
        sheet=wb.worksheets[0]
        require((sheet.max_column or 0)<=512 and (sheet.max_row or 0)<=100000,'请删除多余空行或空列后再导入')
        indexes=None
        result={}
        errors=[]
        lines={}
        category=''
        title=''
        for n,row in enumerate(sheet.iter_rows(),1):
            if indexes is None:
                header=[re.sub(r'\s','',str(c.value or '')) for c in row]
                if all(v in header for v in FIELDS.values()):
                    require(all(header.count(v)==1 for v in FIELDS.values()),'表头有重复列')
                    indexes={k:header.index(v) for k,v in FIELDS.items()}
                else:
                    if n==1: title=next((str(c.value)[:120] for c in row if c.value),'')
                    require(n<15,'前 15 行未找到完整表头，应包含 '+ '、'.join(FIELDS.values()))
                continue
            cells={k:row[i] for k,i in indexes.items()}
            vals={k:c.value for k,c in cells.items()}
            if not any(v is not None and str(v).strip() for v in vals.values()): continue
            try:
                for k,c in cells.items():
                    require(c.data_type!='e',FIELDS[k]+'包含公式错误')
                if str(vals['category'] or '').strip(): category=vals['category']
                vals['category']=category
                code=vals['code']
                if isinstance(code,(float,int)):
                    require(float(code).is_integer() and 0<=code<10**15,'商品代码请用文本格式')
                    mask=cells['code'].number_format
                    vals['code']=str(int(code)).zfill(len(mask) if re.fullmatch('0+',mask or '') else 0)
                if '%' in (cells['rate'].number_format or '') and isinstance(vals['rate'],(int,float)):
                    vals['rate']=fmt(Decimal(str(vals['rate']))*100)+'%'
                item=product(vals,True)
                key=item['code']
                require(key not in lines,f'代码 {key} 与第 {lines.get(key)} 行重复')
                lines[key]=n
                result[key]=item
            except ValueError as e:
                errors.append(f'第 {n} 行：{e}')
        require(indexes is not None,'找不到完整表头，请使用周度定价模板')
        require(not errors,'\n'.join(errors[:30])+('\n共 %d 行错误'%len(errors) if len(errors)>30 else ''))
        require(result,'没有商品数据，未覆盖原定价')
        return title,result
    finally:
        wb.close()

def init(db):
    db.execute('''CREATE TABLE IF NOT EXISTS price_history(
        id INTEGER PRIMARY KEY, stamp TEXT, action TEXT, source TEXT, title TEXT, data TEXT)''')
    db.execute('''CREATE TABLE IF NOT EXISTS prices(
        code TEXT PRIMARY KEY, category TEXT, tier TEXT, name TEXT, unit TEXT, price TEXT,
        rate TEXT, cap TEXT, reviewed INTEGER, edited INTEGER)''')

def write(db,action,source,title,items):
    db.execute("INSERT INTO price_history(stamp,action,source,title,data) VALUES(datetime('now','localtime'),?,?,?,?)",
               (action,source,title,json.dumps(items,ensure_ascii=False)))
    db.execute('DELETE FROM prices')
    db.executemany('INSERT INTO prices VALUES(:code,:category,:tier,:name,:unit,:price,:rate,:cap,:reviewed,:edited)',items.values())
    db.execute('DELETE FROM price_history WHERE id <= (SELECT max(id)-100 FROM price_history)')

def api(db,b):
    init(db)
    history=db.execute('SELECT id,stamp,action,source,title FROM price_history ORDER BY id DESC').fetchall()
    rev=history[0][0] if history else 0
    def load(i):
        row=db.execute('SELECT source,title,data FROM price_history WHERE id=?',(i,)).fetchone()
        require(row,'未找到该版本')
        return row[0],row[1],json.loads(row[2])
    source,title,items=load(rev) if rev else ('手动维护','',{})
    op=b['op']
    if op=='price.read':
        return dict(version=rev,history=history,source=source,title=title,items=list(items.values()))
    require(b.get('version')==rev,'商品定价已更新，请刷新页面后重新操作')
    if op in ('price.preview','price.import'):
        source=str(b['filename'])[:160]
        require(source.lower().endswith('.xlsx'),'请上传 .xlsx 文件')
        try:
            title,items=parse(base64.b64decode(b['data'],validate=True))
        except ValueError: raise
        except Exception as e: raise ValueError('无法读取定价表，请使用未加密的 .xlsx 文件') from e
        if op=='price.preview': return dict(title=title,items=list(items.values()))
        action=f'整表覆盖 · {len(items)} 个商品'
    elif op=='price.edit':
        original=b.get('original')
        item=product(b['item'])
        key=item['code']
        require(original is None or original in items,'原商品不存在')
        require(key==original or key not in items,'商品代码已存在，请核对')
        if original is not None:
            if all(items[original][k]==item[k] for k in FIELDS):
                item=items[original].copy()
            items={key if c==original else c:item if c==original else v for c,v in items.items()}
        else: items[key]=item
        item['reviewed']=bool(b.get('review'))
        action=('新增 ' if original is None else '保存 ')+key+(' · 已复核' if item['reviewed'] else ' · 待复核')
    elif op=='price.review':
        codes=set(b['codes'])
        require(codes and codes<=items.keys(),'请选择有效商品')
        for key in codes: items[key]['reviewed']=bool(b['review'])
        action=('复核' if b['review'] else '取消复核')+f' · {len(codes)} 个商品'
    elif op=='price.remove':
        codes=b.get('codes',[b.get('code')])
        require(isinstance(codes,list) and codes and all(isinstance(k,str) and k in items for k in codes)
                and len(set(codes))==len(codes),'请选择有效且不重复的商品，本次未删除任何商品')
        for key in codes:
            del items[key]
        action='移除 '+codes[0] if len(codes)==1 else f'批量删除 · {len(codes)} 个商品'
    elif op=='price.restore':
        source,title,items=load(b['id'])
        action='恢复价格版本 V'+str(b['id'])
    else: raise ValueError('定价操作无效')
    write(db,action,source,title,items)
    return api(db,{'op':'price.read'})
