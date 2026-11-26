# 📊 RACHID FINANCE

**إدارة مالية ذكية، تنظيم أفضل، ورؤية واضحة لمستقبلك المالي**
*Gestion intelligente – Organisation optimale – Vision financière claire*

A personal and business finance app (a PWA) with its own server and database. The interface is bilingual: Arabic first, with French under every heading. Amounts are in Moroccan dirhams (DH), on Africa/Casablanca time.

---

## العربية

### المميزات
| القسم | ما يوفره |
|---|---|
| الصفحة الرئيسية | 4 مؤشرات (مداخيل/مصاريف الشركة، مداخيل/مصاريف شخصية) شهرياً أو سنوياً، نتيجة كل حساب، رسم بياني، أرصدة البنوك، الفواتير غير المؤداة، آخر العمليات |
| حساب الشركة | مداخيل، مصاريف، فواتير صادرة وواردة، حساب شهري، حساب سنوي |
| الحساب الشخصي | مداخيل، مصاريف (مع تصنيفات قابلة للإضافة)، حساب شهري، حساب سنوي |
| الفواتير | بنود (كمية × ثمن الوحدة) مع نسبة الضريبة على القيمة المضافة لكل بند (0، 7، 10، 14، 20%)، المجاميع HT / TVA / TTC، ملخص الضريبة المحصلة والقابلة للخصم والمستحقة، حالة تلقائية: مؤداة / غير مؤداة / مؤداة جزئياً، أداء جزئي، طباعة الفاتورة |
| البنوك | حسابات للشركة وللشخصي، رصيد افتتاحي، إيداع، سحب، تحويل بين الحسابات، كشف بالرصيد المتراكم، استيراد كشف CSV/Excel مع مطابقة تلقائية |
| الوثائق | أرشيف PDF وصور مرتبط بالعمليات والفواتير، بحث بالتاريخ أو رقم الفاتورة أو النوع، الملفات مشفرة على الخادم |
| التقارير | 11 تقريراً (العشرة المطلوبة + تقرير الفواتير) بصيغ PDF وExcel وCSV |
| البحث | حسب التاريخ، الفترة، الشهر، السنة، النوع، الحساب، التصنيف، المبلغ (أدنى/أقصى)، الجهة، رقم الفاتورة، طريقة الأداء |
| الإعدادات | معلومات المالك والشركة (ICE، IF، RC)، اللغة، العملة، التصنيفات، كلمة المرور، الأجهزة المتصلة، النسخ الاحتياطية، استيراد وتصدير البيانات |

### قواعد الحساب
- **فصل تام**: كل عملية مرتبطة بحساب واحد (الشركة أو الشخصي) ولا يمكن تغييره بعد التسجيل. التصنيفات والحسابات البنكية خاصة بكل قسم، والخادم يرفض أي خلط بينهما.
- **حساب تلقائي**: المجاميع الشهرية والسنوية ومؤشرات الصفحة الرئيسية تُحسب مباشرة من العمليات المسجلة ولا تُدخل يدوياً، لذلك يتحدث كل شيء فور الإضافة أو التعديل أو الحذف.
  - النتيجة الشهرية = مجموع المداخيل − مجموع المصاريف
- **الضريبة على القيمة المضافة (TVA)**: تُحسب لكل بند (المبلغ HT × النسبة)، ومجموع الفاتورة هو TTC. الأداءات والحالة والمداخيل والمصاريف تُحسب بمبلغ TTC، أي المبلغ الذي يُؤدى فعلاً. الضريبة المحصلة تأتي من الفواتير الصادرة، والقابلة للخصم من الفواتير الواردة، حسب تاريخ الفاتورة. الفواتير القديمة تُعتبر بنسبة 0%.
- **بدون احتساب مزدوج**: الفاتورة وحدها لا تُحتسب؛ يُحتسب **أداؤها** فقط. الفاتورة الصادرة تصبح مدخولاً للشركة، والواردة مصروفاً للشركة. لا يمكن الأداء بأكثر من المتبقي، ويُنبَّه المستخدم إذا أدخل رقم فاتورة مسجلاً سابقاً.
- **التحويل بين الحسابات البنكية** ليس مدخولاً ولا مصروفاً.

### الحماية
- كلمة مرور مُجزّأة بـ scrypt، وجلسات في cookie من نوع httpOnly وSameSite=Strict، وإيقاف الدخول 15 دقيقة بعد 5 محاولات خاطئة، وحماية من CSRF.
- تشفير AES‑256‑GCM للوثائق المرفوعة ولأرقام الحسابات البنكية.
- نسخة احتياطية تلقائية يومية على الخادم، ونسخة كاملة قابلة للتحميل (قاعدة البيانات + الوثائق) مشفرة بكلمة المرور، واسترجاع من نسخة.
- البيانات المالية لا تُخزَّن أبداً في ذاكرة المتصفح؛ هي في قاعدة بيانات SQLite على الخادم، ولذلك يرى الهاتف والحاسوب نفس البيانات.

---

## Français

### Lancer en local
```bash
npm install
npm start                    # http://localhost:3000
```
Au premier lancement, l'app demande de créer le compte propriétaire (mot de passe de 8 caractères minimum).

Données de démonstration (dossier séparé) :
```bash
RF_DATA_DIR=./demo-data npm run demo     # login : rachid / demo12345
RF_DATA_DIR=./demo-data npm start
```

Tests (calculs, séparation, factures, banque, import, chiffrement, rapports, sauvegarde) :
```bash
npm test
```

### Mise en production (téléphone + ordinateur synchronisés)
L'app doit tourner sur **un serveur accessible en HTTPS** (VPS, ou un PC/NAS allumé à la maison). C'est ce qui synchronise le téléphone et l'ordinateur, et ce qui permet d'installer l'app sur le téléphone.

```bash
docker compose up -d --build     # données dans ./data
```
Placez un reverse proxy HTTPS devant (Caddy est le plus simple : `finance.mondomaine.ma { reverse_proxy localhost:3000 }`).
Sur le téléphone, ouvrez l'adresse dans Chrome, puis **« Ajouter à l'écran d'accueil / Installer l'application »**.

| Variable | Rôle |
|---|---|
| `PORT` | port HTTP (3000) |
| `RF_DATA_DIR` | dossier des données (base, documents, sauvegardes, clé) |
| `RF_SECURE_COOKIE=1` | cookie limité au HTTPS (production) |
| `RF_TRUST_PROXY=1` | derrière un reverse proxy |
| `RF_SECRET` | (optionnel) clé de chiffrement fournie par l'environnement au lieu du fichier `data/secret.key` |

⚠️ **Sauvegardez le dossier `data/`** ou téléchargez régulièrement la sauvegarde chiffrée (Paramètres → Sauvegardes). Sans `secret.key`, les documents ne peuvent pas être déchiffrés (la sauvegarde téléchargeable inclut la clé, protégée par votre mot de passe).

### Import d'un relevé bancaire
Banque → un compte → **Importer un relevé** → fichier CSV ou `.xlsx`. Les colonnes Date, Libellé, Débit, Crédit ou Montant sont détectées automatiquement et peuvent être corrigées à la main. Pour chaque ligne :
- **rapprochée** : la ligne correspond à une opération déjà saisie (même montant, ±3 jours) et lui est liée, sans créer de doublon ;
- **nouvelle** : la ligne est créée comme recette/dépense, comme simple mouvement de trésorerie, ou ignorée ;
- **déjà importée** : la ligne est reconnue et ignorée, ce qui permet de réimporter le même fichier sans risque.

### Architecture
```
server/
  index.js      serveur Express, en-têtes de sécurité, fichiers statiques
  db.js         schéma SQLite, catégories par défaut
  finance.js    règles métier et calculs automatiques (montants en centimes)
  security.js   mots de passe, sessions, chiffrement AES-GCM, CSRF
  importer.js   import CSV/XLSX et rapprochement bancaire
  reports.js    les 11 rapports (JSON → PDF, Excel, CSV)
  backup.js     sauvegardes automatiques, export/restauration chiffrés
  routes.js     API REST /api/*
public/          PWA (HTML/CSS/JS sans étape de build), service worker, manifeste
test/            tests de l'API (node --test)
```
L'export PDF passe par l'impression du navigateur (« Enregistrer en PDF »), sur une mise en page A4 dédiée. C'est ce qui garantit un rendu correct de l'arabe.

### Application Android autonome
Le dossier [`mobile/`](mobile/README.md) produit un APK qui fonctionne **sans serveur** : base de données chiffrée sur le téléphone, même logique de calcul, sauvegardes compatibles avec le serveur.

### Évolutions possibles
- Numérotation des factures personnalisable
- Connexion bancaire directe, si une API bancaire marocaine sûre devient disponible
- Rappels d'échéance des factures
