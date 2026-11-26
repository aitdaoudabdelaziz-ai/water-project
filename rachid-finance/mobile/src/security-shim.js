// على الهاتف: قاعدة البيانات كلها مشفرة (AES-256-GCM بمفتاح مشتق من كلمة المرور)،
// لذلك تُخزن الحقول داخلها كما هي. البادئة "plain:" يفهمها الخادم أيضاً عند استرجاع نسخة.
// Mobile : la base entière est chiffrée au repos ; les champs sensibles y sont stockés tels quels.
export function encryptText(s) { return s == null || s === '' ? null : 'plain:' + String(s); }
export function decryptText(s) { return s && s.startsWith('plain:') ? s.slice(6) : ''; }
export default { encryptText, decryptText };
