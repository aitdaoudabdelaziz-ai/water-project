'use strict';
// بيانات تجريبية – Données de démonstration (usage: RF_DATA_DIR=./demo-data node scripts/demo-data.js)
const dbm = require('../server/db');
const F = require('../server/finance');
const sec = require('../server/security');
dbm.open();
const db = dbm.get();
if (!db.prepare('SELECT COUNT(*) c FROM users').get().c) {
  db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run('rachid', sec.hashPassword('demo12345'));
}
F.saveSettings({ owner_name: 'Rachid', company_name: 'Rachid Production SARL', address: 'Casablanca, Maroc', phone: '+212 6 00 00 00 00', ice: '001234567000089' });
const cat = (s, k, n) => db.prepare('SELECT id FROM categories WHERE scope=? AND kind=? AND name_ar LIKE ?').get(s, k, `%${n}%`).id;
const cb = F.saveBankAccount({ scope: 'company', name: 'حساب الشركة', bank_name: 'Attijariwafa bank', account_number: '007780000123456789012345', opening_balance: 4500000, opening_date: '2026-01-01' });
const pb = F.saveBankAccount({ scope: 'personal', name: 'الحساب الشخصي', bank_name: 'CIH Bank', account_number: '230780000998877665544', opening_balance: 1200000, opening_date: '2026-01-01' });
const clients = ['Studio Atlas', 'Agence Nour', 'Maroc Events', 'Hôtel Sahara', 'Ville de Rabat'];
for (let m = 1; m <= 11; m++) {
  const mm = String(m).padStart(2, '0');
  const n = 2 + (m % 3);
  for (let i = 0; i < n; i++) F.createTransaction({ scope: 'company', kind: 'income', date: `2026-${mm}-${String(5 + i * 7).padStart(2, '0')}`, amount: (8000 + ((m * 37 + i * 53) % 12) * 1500) * 100, category_id: cat('company', 'income', i % 2 ? 'تصوير' : 'خدمات'), party: clients[(m + i) % 5], description: i % 2 ? 'Tournage publicitaire' : 'Prestation vidéo', payment_method: i % 2 ? 'check' : 'transfer', bank_account_id: cb.id }, { allowDuplicate: true });
  F.createTransaction({ scope: 'company', kind: 'expense', date: `2026-${mm}-03`, amount: 650000, category_id: cat('company', 'expense', 'الكراء'), party: 'Propriétaire', description: 'Loyer bureau', payment_method: 'transfer', bank_account_id: cb.id }, { allowDuplicate: true });
  F.createTransaction({ scope: 'company', kind: 'expense', date: `2026-${mm}-12`, amount: (1500 + (m * 211) % 2500) * 100, category_id: cat('company', 'expense', 'الوقود'), party: 'Afriquia', description: 'Carburant', payment_method: 'card', bank_account_id: cb.id }, { allowDuplicate: true });
  if (m % 2) F.createTransaction({ scope: 'company', kind: 'expense', date: `2026-${mm}-18`, amount: (3000 + (m * 97) % 6000) * 100, category_id: cat('company', 'expense', 'كراء المعدات'), party: 'Cam Rent', description: 'Location caméra', payment_method: 'cash' }, { allowDuplicate: true });
  F.createTransaction({ scope: 'personal', kind: 'income', date: `2026-${mm}-01`, amount: 1500000, category_id: cat('personal', 'income', 'الراتب'), description: 'Salaire', payment_method: 'transfer', bank_account_id: pb.id }, { allowDuplicate: true });
  F.createTransaction({ scope: 'personal', kind: 'expense', date: `2026-${mm}-05`, amount: 450000, category_id: cat('personal', 'expense', 'المنزل'), description: 'Loyer maison', payment_method: 'transfer', bank_account_id: pb.id }, { allowDuplicate: true });
  F.createTransaction({ scope: 'personal', kind: 'expense', date: `2026-${mm}-09`, amount: (2000 + (m * 131) % 1500) * 100, category_id: cat('personal', 'expense', 'الأكل'), party: 'Marjane', description: 'Courses', payment_method: 'card' }, { allowDuplicate: true });
  F.createTransaction({ scope: 'personal', kind: 'expense', date: `2026-${mm}-15`, amount: 39900, category_id: cat('personal', 'expense', 'الهاتف'), party: 'Maroc Telecom', description: 'Internet', payment_method: 'card' }, { allowDuplicate: true });
  F.createTransaction({ scope: 'personal', kind: 'expense', date: `2026-${mm}-20`, amount: (800 + (m * 71) % 1200) * 100, category_id: cat('personal', 'expense', 'العائلة'), description: 'Famille', payment_method: 'cash' }, { allowDuplicate: true });
}
const inv = F.saveInvoice({ direction: 'out', number: 'F-2026-001', date: '2026-11-02', due_date: '2026-12-02', party: 'Maroc Events', category_id: cat('company', 'income', 'خدمات'), payment_method: 'transfer', items: [{ description: 'Tournage événement (2 jours)', quantity: 2, unit_price: 900000 }, { description: 'Montage et étalonnage', quantity: 1, unit_price: 600000 }] });
F.payInvoice(inv.id, { amount: 1000000, date: '2026-11-10', payment_method: 'transfer', bank_account_id: cb.id });
F.saveInvoice({ direction: 'out', number: 'F-2026-002', date: '2026-11-15', party: 'Hôtel Sahara', items: [{ description: 'Film promotionnel', quantity: 1, unit_price: 1500000 }] });
F.saveInvoice({ direction: 'in', number: 'CR-5521', date: '2026-11-08', party: 'Cam Rent', category_id: cat('company', 'expense', 'كراء المعدات'), items: [{ description: 'Location kit caméra', quantity: 3, unit_price: 120000 }], pay_now: { payment_method: 'cash' } });
F.transfer({ from_account_id: cb.id, to_account_id: pb.id, amount: 500000, date: '2026-10-30', description: 'Prélèvement associé' });
console.log('demo data ok — login: rachid / demo12345');
