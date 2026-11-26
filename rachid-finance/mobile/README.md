# RACHID FINANCE – تطبيق Android مستقل

التطبيق يعمل **بالكامل داخل الهاتف**، بدون خادم وبدون إنترنت. يستعمل نفس الواجهة (`../public`) ونفس منطق الحساب (`../server/finance.js` و`reports.js` و`importer.js`)، لذلك تبقى النتائج مطابقة للنسخة التي تعمل على الخادم.

| | |
|---|---|
| قاعدة البيانات | SQLite داخل التطبيق (sql.js)، محفوظة في ملف مشفر (AES‑256‑GCM) في المجلد الخاص بالتطبيق |
| كلمة المرور | تُشتق منها مفتاح فك التشفير (PBKDF2‑SHA256، 310,000 تكرار). بدونها لا يمكن قراءة البيانات |
| الوثائق | مشفرة بنفس المفتاح |
| القفل التلقائي | بعد 5 دقائق في الخلفية، وعند إغلاق التطبيق |
| النسخ الاحتياطي | نسخة تلقائية يومية داخل الهاتف، وملف `.rfbackup` مشفر يُصدَّر عبر المشاركة (Drive، WhatsApp، بريد…) |
| التوافق | ملف `.rfbackup` من الهاتف يُسترجع على الخادم، والعكس صحيح |
| PDF | عبر خدمة الطباعة في Android («حفظ بتنسيق PDF») |
| الخصوصية | لا لقطات شاشة داخل التطبيق (FLAG_SECURE) |

⚠️ **البيانات موجودة على هذا الهاتف فقط.** إذا حُذف التطبيق أو ضاع الهاتف، فلا سبيل لاسترجاعها إلا من نسخة `.rfbackup`. صدّر نسخة بانتظام واحفظها خارج الهاتف: الإعدادات ← النسخ الاحتياطية ← تحميل نسخة كاملة مشفرة. على هاتف جديد، يقترح التطبيق في أول شاشة استرجاع نسخة.

## البناء
المتطلبات: Node 20+، Java 17+، Android SDK (platform 34 و build-tools 34).
```bash
cd rachid-finance && npm ci            # exceljs, chart.js, polices (partagés avec le serveur)
cd mobile && npm ci
node build.js                          # → www/ (interface + API locale regroupée dans www/js/local.js)
npx cap add android                    # première fois seulement
cp native/*.java android/app/src/main/java/ma/rachid/finance/
cp -r android-res/* android/app/src/main/res/
npx cap sync android
cd android && ./gradlew assembleRelease
# signature (même clé pour chaque mise à jour, sinon Android refuse d'installer par-dessus) :
zipalign -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk aligned.apk
apksigner sign --ks rachid-finance.jks --ks-key-alias rachidfinance --out RachidFinance.apk aligned.apk
```
Avant chaque nouvelle version : augmentez `versionCode` dans `android/app/build.gradle`.

`src/` : `boot.js` (interception des appels `/api`, fichiers, impression, bouton retour, verrouillage), `api.js` (routes), `vault.js` (clés et stockage chiffré), `sqlite-adapter.js` (sql.js avec l'API de better-sqlite3), `db-mobile.js`, `crypto-shim.js`, `security-shim.js`.
