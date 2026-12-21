import os,base64,hmac,hashlib,secrets,time,sqlite3,json
from http.cookies import SimpleCookie
from pathlib import Path
import audit,center,mobile
center.DB=Path('/var/lib/retail-price/organization.sqlite')
center.HOST='price.example.com'
center.URL='https://'+center.HOST
MONTH=30*86400

def credentials(db):
    db.execute('create table if not exists admin_password(id integer primary key,salt text,digest text)')
    return db.execute('select salt,digest from admin_password where id=1').fetchone() or (os.environ['PRICE_SALT'],os.environ['PRICE_HASH'])

def derive(password,salt):
    return hashlib.pbkdf2_hmac('sha256',password,bytes.fromhex(salt),300000).hex()

class Protected(center.Handler):
    def change_password(self):
        if not self.session() or self.headers.get('X-Local')!=center.TOKEN:
            return self.reply({'error':'请刷新页面并重新登录。'},403)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=4096:raise ValueError
            data=json.loads(self.rfile.read(n))
            old,new,confirm=(data[k] for k in ('old','new','confirm'))
            if not all(isinstance(v,str) for v in (old,new,confirm)):raise ValueError
            if new!=confirm:return self.reply({'error':'两次新密码不一致。'},400)
            if len(new)<12 or len(new.encode())>=128 or not new.strip() or old==new:
                return self.reply({'error':'请使用与原密码不同的密码，至少 12 个字符，最多 127 字节。'},400)
            with center.closing(sqlite3.connect(center.DB)) as db, db:
                db.execute('begin immediate')
                salt,current=credentials(db)
                if not hmac.compare_digest(derive(old.encode(),salt),current):
                    return self.reply({'error':'原密码不正确。'},400)
                salt=secrets.token_hex(24)
                db.execute('insert or replace into admin_password values(1,?,?)',(salt,derive(new.encode(),salt)))
                db.execute('delete from admin_sessions')
        except (ValueError,TypeError,KeyError):
            return self.reply({'error':'请检查密码输入。'},400)
        return self.session('logout')

    def basic(self):
        try:
            scheme,encoded=self.headers.get('Authorization','').split(' ',1)
            user,pwd=base64.b64decode(encoded,validate=True).split(b':',1)
            if scheme.lower()=='basic' and user==b'admin' and len(pwd)<128:
                with center.closing(sqlite3.connect(center.DB)) as db, db:
                    salt,current=credentials(db)
                return hmac.compare_digest(derive(pwd,salt),current)
        except ValueError:pass
        return False

    def session(self,action='read'):
        cookies=SimpleCookie(self.headers.get('Cookie',''))
        old=cookies.get('__Host-priceadmin')
        if not old and action=='read':return 0
        def fingerprint(key):
            return hmac.new(os.environ['PRICE_HASH'].encode(),key.encode(),hashlib.sha256).hexdigest()
        token=fingerprint(old.value if old else '')
        now=time.time()
        with center.closing(sqlite3.connect(center.DB)) as db, db:
            db.execute('create table if not exists admin_sessions(token text primary key,expiry real)')
            if action=='read':
                row=db.execute('select expiry from admin_sessions where token=? and expiry>?',(token,now)).fetchone()
                return row[0] if row else 0
            db.execute('delete from admin_sessions where token=? or expiry<=?',(token,now))
            key=''
            if action=='login':
                key=secrets.token_urlsafe(32)
                db.execute('insert into admin_sessions values(?,?)',(fingerprint(key),now+MONTH))
        self.send_response(204)
        self.send_header('Set-Cookie',f'__Host-priceadmin={key}; Max-Age={MONTH if key else 0}; Path=/; Secure; HttpOnly; SameSite=Lax')
        self.send_header('Cache-Control','no-store')
        self.end_headers()

    def do_GET(self):
        if self.headers.get('Host')!=center.HOST:return self.reply({},403)
        if self.path.startswith('/mobile'):
            return mobile.handle(self,center.URL,center.ROOT,center.DB)
        if self.path=='/login-form':
            return self.reply((center.ROOT/'login.html').read_bytes(),mime='text/html')
        if self.path=='/login.js':
            return self.reply((center.ROOT/'login.js').read_bytes(),mime='text/javascript')
        if self.session() or self.basic():
            if self.path=='/':
                page=(center.ROOT/'index.html').read_bytes().replace(b'__TOKEN__',center.TOKEN.encode())
                return self.reply(page.replace(b'<small id="local">', '<button id="adminExit">退出登录</button><small hidden id="local">'.encode()),mime='text/html')
            return super().do_GET()
        if self.path=='/':return self.reply((center.ROOT/'login.html').read_bytes(),mime='text/html')
        self.reply({},401)

    def do_POST(self):
        if self.headers.get('Host')!=center.HOST or self.headers.get('Origin')!=center.URL:return self.reply({},403)
        if self.path=='/change-password':return self.change_password()
        if self.path in ('/login','/logout'):
            if self.path=='/login' and not self.basic():return self.reply({},401)
            return self.session(self.path[1:])
        expiry=self.session()
        if self.path.startswith('/mobile'):
            return mobile.handle(self,center.URL,center.ROOT,center.DB,expiry)
        if expiry or self.basic():return super().do_POST()
        self.reply({'error':'登录已过期，请刷新页面重新登录。'},401)
if __name__=='__main__':
    center.HTTPServer(('127.0.0.1',18862),Protected).serve_forever()
