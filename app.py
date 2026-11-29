from flask import Flask, request, redirect, url_for, session, render_template_string, flash
import sqlite3, os, time, random
from werkzeug.security import generate_password_hash, check_password_hash

BASE=os.path.dirname(os.path.abspath(__file__)); DB=os.path.join(BASE,'chaubet.db')
app=Flask(__name__); app.secret_key=os.environ.get('SECRET_KEY','change-this-secret-before-deploying')
RECHARGE=3*60*60; MAX_PACKS=5; CARDS_PER_PACK=5
# Catalogue initial : les visuels originaux des 23 cartes sont conservés.
DATA=[
('TC',90,'RO','card_01.jpg'),('Malo',96,'DIRLO','card_02.jpg'),('Alex',84,'COA','card_03.jpg'),('Aristide',69,'EQ','card_04.jpg'),('Nino',90,'RO','card_05.jpg'),('Gamin',85,'CO','card_06.jpg'),('Pierrick',92,'RZ','card_07.jpg'),('Assu',85,'RO','card_08.jpg'),('Elom',48,'EQ','card_09.jpg'),('Lucas',96,'ADI','card_10.jpg'),('Louise',92,'RO','card_11.jpg'),('Oliver',82,'CO','card_12.jpg'),('William',89,'RO','card_13.jpg'),('Velas',83,'DIR','card_14.jpg'),('Hermano',91,'ASS','card_15.jpg'),('Abder',86,'RZ','card_16.jpg'),('Sacha',88,'EQ','card_17.jpg'),('Amine',81,'EQ','card_18.jpg'),('Félix',89,'EQ','card_19.jpg'),('Thomas',96,'SUP','card_20.jpg'),('Rim',87,'RO','card_21.jpg'),('Manon',80,'ASS','card_22.jpg'),('Charles',91,'RO','card_23.jpg')]

def rarity(ovr):
    if ovr>=94: return 'Légendaire','legendary'
    if ovr>=90: return 'Ultra rare','ultra'
    if ovr>=85: return 'Super rare','super'
    if ovr>=80: return 'Rare','rare'
    if ovr>=65: return 'Peu commune','uncommon'
    return 'Commune','common'

def db():
    c=sqlite3.connect(DB); c.row_factory=sqlite3.Row; return c

def init():
    c=db(); c.executescript('''CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, password TEXT NOT NULL, created REAL NOT NULL, last_pack REAL NOT NULL, packs INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, name TEXT, overall INTEGER, position TEXT, image TEXT, rarity TEXT, rarity_key TEXT);
    CREATE TABLE IF NOT EXISTS inventory(user_id INTEGER, card_id INTEGER, obtained REAL, FOREIGN KEY(user_id) REFERENCES users(id));''')
    if 'packs' not in [r['name'] for r in c.execute('PRAGMA table_info(users)').fetchall()]: c.execute('ALTER TABLE users ADD COLUMN packs INTEGER NOT NULL DEFAULT 0')
    if c.execute('SELECT COUNT(*) n FROM cards').fetchone()['n']==0:
        for name,ovr,pos,img in DATA:
            label,key=rarity(ovr); c.execute('INSERT INTO cards(name,overall,position,image,rarity,rarity_key) VALUES(?,?,?,?,?,?)',(name,ovr,pos,img,label,key))
    c.commit(); c.close()
init()

def current_user():
    if 'uid' not in session: return None
    c=db(); u=c.execute('SELECT * FROM users WHERE id=?',(session['uid'],)).fetchone(); c.close(); return u

def refresh_user(u):
    now=time.time(); packs=u['packs']; stamp=u['last_pack']
    if packs>=MAX_PACKS:
        if now-stamp>0: stamp=now
        packs=MAX_PACKS
    else:
        earned=max(0,int((now-stamp)//RECHARGE))
        if earned:
            gained=min(earned,MAX_PACKS-packs); packs+=gained; stamp+=gained*RECHARGE
            if packs==MAX_PACKS: stamp=now
    c=db(); c.execute('UPDATE users SET packs=?,last_pack=? WHERE id=?',(packs,stamp,u['id'])); c.commit(); c.close()
    return packs,stamp

LAYOUT='''<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chaubet Ultimate</title><link rel="stylesheet" href="{{url_for('static',filename='style.css')}}"></head><body><header><a class="brand" href="{{url_for('home')}}"><span class="brand-mark">CU</span><span>CHAUBET <b>ULTIMATE</b></span></a>{% if user %}<nav><a href="{{url_for('home')}}">Accueil</a><a href="{{url_for('collection')}}">Ma collection</a><span class="user-pill">{{user.username}}</span><a href="{{url_for('logout')}}">Déconnexion</a></nav>{% endif %}</header><main>{% with messages=get_flashed_messages() %}{% if messages %}<div class="notice">{{messages[0]}}</div>{% endif %}{% endwith %}{{content|safe}}</main><footer>CHAUBET ULTIMATE <span>Un jeu de collection indépendant, non affilié à McDonald’s.</span></footer></body></html>'''
def page(content,user=None,**kw): return render_template_string(LAYOUT,content=render_template_string(content,**kw),user=user)

@app.route('/')
def home():
    u=current_user()
    if not u:
        return page('''<section class="hero"><div class="eyebrow">LE CLUB DES LÉGENDES</div><h1>Ta brigade.<br><em>Ta collection.</em></h1><p>Ouvre des boosters, découvre les équipiers et complète ta collection Chaubet.</p><div class="actions"><a class="btn gold" href="{{url_for('register')}}">Créer un compte</a><a class="btn ghost" href="{{url_for('login')}}">Se connecter</a></div><div class="hero-foot">23 cartes au lancement · 5 cartes par booster · Une recharge toutes les 3 heures</div></section><section class="feature-grid"><article><b>01 / OUVRIR</b><h3>Le frisson du pack</h3><p>Cinq cartes révélées une à une à chaque ouverture.</p></article><article><b>02 / COLLECTIONNER</b><h3>Complète l'album</h3><p>Retrouve tes cartes, tes raretés et tes doublons.</p></article><article><b>03 / PATIENTER</b><h3>Recharge automatique</h3><p>Un booster toutes les 3 heures, jusqu'à 5 en réserve.</p></article></section>''')
    count,stamp=refresh_user(u); now=time.time(); remaining=max(0,RECHARGE-(now-stamp)) if count<MAX_PACKS else 0
    cards=db().execute('SELECT COUNT(*) n FROM cards').fetchone()['n']; owned=db().execute('SELECT COUNT(*) n FROM inventory WHERE user_id=?',(u['id'],)).fetchone()['n']
    content='''<section class="welcome"><div><div class="eyebrow">ESPACE JOUEUR</div><h1>Salut, {{u.username}}.</h1><p>Prêt à renforcer ton équipe ?</p></div><div class="booster-counter"><span>BOOSTERS DISPONIBLES</span><strong>{{count}}<small> / 5</small></strong><div class="meter"><i style="width:{{count*20}}%"></i></div><small id="timer" data-seconds="{{remaining}}">{% if count==5 %}Réserve pleine{% else %}Prochain booster dans {{clock}}{% endif %}</small></div></section><section class="pack-zone"><div class="pack-art"><div class="pack-shine"></div><div class="pack-logo">CU</div><div class="pack-title">CHAUBET<br><b>ULTIMATE</b></div><div class="pack-five">5 CARTES À DÉCOUVRIR</div></div><div class="pack-copy"><div class="eyebrow">BOOSTER STANDARD</div><h2>Qui va rejoindre<br>ta collection ?</h2><p>Chaque booster contient cinq cartes aléatoires. Les doublons sont conservés.</p><form method="post" action="{{url_for('open_pack')}}"><button class="btn gold open-btn" {% if count==0 %}disabled{% endif %}>{{'Ouvrir mon booster' if count>0 else 'Aucun booster disponible'}}</button></form><small>{{count}} booster(s) en réserve · maximum 5</small></div></section><section class="stats-row"><div><strong>{{owned}}</strong><span>Cartes obtenues</span></div><div><strong>{{cards}}</strong><span>Cartes au catalogue</span></div><div><strong>{{unique}}</strong><span>Cartes différentes</span></div><a class="btn ghost" href="{{url_for('collection')}}">Voir ma collection →</a></section>'''
    c=db(); unique=c.execute('SELECT COUNT(DISTINCT card_id) n FROM inventory WHERE user_id=?',(u['id'],)).fetchone()['n']; c.close()
    return page(content,u,u=u,count=count,remaining=int(remaining),clock=f'{int(remaining//3600):02d}:{int((remaining%3600)//60):02d}:{int(remaining%60):02d}',owned=owned,cards=cards,unique=unique)

@app.route('/register',methods=['GET','POST'])
def register():
    if request.method=='POST':
        name=request.form.get('username','').strip(); pw=request.form.get('password','')
        if len(name)<3 or len(name)>18 or not name.replace('_','').replace('-','').isalnum(): flash('Le pseudo doit faire 3 à 18 caractères (lettres, chiffres, _ ou -).')
        elif len(pw)<8: flash('Choisis un mot de passe de 8 caractères minimum.')
        else:
            try:
                c=db(); cur=c.execute('INSERT INTO users(username,password,created,last_pack,packs) VALUES(?,?,?,?,0)',(name,generate_password_hash(pw),time.time(),time.time())); c.commit(); session['uid']=cur.lastrowid; c.close(); return redirect(url_for('home'))
            except sqlite3.IntegrityError: flash('Ce pseudo est déjà utilisé.')
    return page('''<section class="auth"><div class="eyebrow">NOUVEAU JOUEUR</div><h1>Rejoins le club.</h1><p>Crée ton compte avec un pseudo et un mot de passe.</p><form method="post"><label>Pseudo<input name="username" minlength="3" maxlength="18" required autocomplete="username" placeholder="TonPseudo"></label><label>Mot de passe<input type="password" name="password" minlength="8" required autocomplete="new-password" placeholder="8 caractères minimum"></label><button class="btn gold">Créer mon compte</button></form><p class="muted">Pas de pack cadeau : ton premier booster arrive après 3 heures.</p><a href="{{url_for('login')}}">J'ai déjà un compte</a></section>''')

@app.route('/login',methods=['GET','POST'])
def login():
    if request.method=='POST':
        c=db(); u=c.execute('SELECT * FROM users WHERE username=?',(request.form.get('username','').strip(),)).fetchone(); c.close()
        if u and check_password_hash(u['password'],request.form.get('password','')): session['uid']=u['id']; return redirect(url_for('home'))
        flash('Pseudo ou mot de passe incorrect.')
    return page('''<section class="auth"><div class="eyebrow">BON RETOUR</div><h1>Reconnecte-toi.</h1><form method="post"><label>Pseudo<input name="username" required autocomplete="username"></label><label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label><button class="btn gold">Se connecter</button></form><a href="{{url_for('register')}}">Créer un compte</a></section>''')

@app.route('/logout')
def logout(): session.clear(); return redirect(url_for('home'))

@app.route('/open',methods=['POST'])
def open_pack():
    u=current_user()
    if not u: return redirect(url_for('login'))
    count,stamp=refresh_user(u)
    if count<1: flash('Tu n’as pas encore de booster disponible.'); return redirect(url_for('home'))
    c=db(); remaining_packs=count-1; new_stamp=time.time() if count==MAX_PACKS else stamp; c.execute('UPDATE users SET packs=?,last_pack=? WHERE id=?',(remaining_packs,new_stamp,u['id']))
    # Pondération par rareté : les cartes haut de gamme sont volontairement plus difficiles à tirer.
    weights={'common':48,'uncommon':25,'rare':14,'super':8,'ultra':4,'legendary':1}
    pool=c.execute('SELECT * FROM cards').fetchall(); chosen=[]
    for _ in range(CARDS_PER_PACK):
        chosen.append(random.choices(pool,weights=[weights[x['rarity_key']] for x in pool],k=1)[0])
    for card in chosen: c.execute('INSERT INTO inventory(user_id,card_id,obtained) VALUES(?,?,?)',(u['id'],card['id'],time.time()))
    c.commit(); c.close(); session['last_open']=[dict(x) for x in chosen]
    return redirect(url_for('reveal'))

@app.route('/reveal')
def reveal():
    u=current_user()
    if not u: return redirect(url_for('login'))
    cards=session.get('last_open')
    if not cards: return redirect(url_for('home'))
    return page('''<section class="reveal-head"><div class="eyebrow">NOUVELLE OUVERTURE</div><h1>Ton équipe s'agrandit.</h1><p>Voici les cinq cartes de ton booster.</p></section><div class="card-grid">{% for c in cards %}<article class="player-card {{c.rarity_key}}"><img src="{{url_for('static',filename='cards/'+c.image)}}"><div class="card-caption"><span>{{c.rarity}}</span><b>{{c.name}}</b><small>{{c.position}} · {{c.overall}} GEN</small></div></article>{% endfor %}</div><div class="center-actions"><a class="btn gold" href="{{url_for('collection')}}">Voir ma collection</a><a class="btn ghost" href="{{url_for('home')}}">Retour à l'accueil</a></div>''',u,cards=cards)

@app.route('/collection')
def collection():
    u=current_user()
    if not u: return redirect(url_for('login'))
    c=db(); rows=c.execute('''SELECT cards.*,COUNT(inventory.id) copies FROM cards LEFT JOIN inventory ON cards.id=inventory.card_id AND inventory.user_id=? GROUP BY cards.id ORDER BY cards.overall DESC''',(u['id'],)).fetchall(); total=c.execute('SELECT COUNT(*) n FROM inventory WHERE user_id=?',(u['id'],)).fetchone()['n']; c.close()
    return page('''<section class="collection-head"><div><div class="eyebrow">ALBUM DU JOUEUR</div><h1>Ma collection</h1><p>{{total}} exemplaire(s) · {{owned}} / {{rows|length}} cartes découvertes</p></div></section><div class="card-grid collection-grid">{% for c in rows %}<article class="player-card {{c.rarity_key}} {% if not c.copies %}locked{% endif %}">{% if c.copies %}<img src="{{url_for('static',filename='cards/'+c.image)}}">{% else %}<div class="locked-card"><span>?</span></div>{% endif %}<div class="card-caption"><span>{{c.rarity}}</span><b>{{c.name if c.copies else 'Non découverte'}}</b><small>{% if c.copies %}{{c.position}} · {{c.overall}} GEN · x{{c.copies}}{% else %}À découvrir{% endif %}</small></div></article>{% endfor %}</div>''',u,rows=rows,total=total,owned=sum(1 for x in rows if x['copies']))

if __name__=='__main__': app.run(host='0.0.0.0',port=5000,debug=True)
