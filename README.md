# GymTrack — تطبيق إدارة القاعات الرياضية (PWA)

يعمل على Android و iPhone، قابل للتثبيت، يعمل دون إنترنت، وبياناته تُحفظ سحابيًا عبر Firebase (مجاني).

## 1) إعداد Firebase (مرة واحدة، 5 دقائق)
1. ادخل إلى https://console.firebase.google.com ← **Add project**.
2. **Build ← Authentication ← Get started ← Email/Password ← Enable**.
3. **Build ← Firestore Database ← Create database** (اختر Production mode وأقرب منطقة).
4. في تبويب **Rules** الصق محتوى الملف `firestore.rules` ثم **Publish**.
5. **Project settings (⚙️) ← Your apps ← Web (</>)** سجّل تطبيقًا، وانسخ كائن `firebaseConfig`.
6. الصقه في ملف `firebase-config.js` مكان القيم الحالية.

## 2) الرفع على GitHub Pages
1. أنشئ مستودعًا جديدًا (Public) وارفع **كل** محتويات هذا المجلد (بما فيها `.nojekyll`).
2. **Settings ← Pages ← Deploy from a branch ← main / (root) ← Save**.
3. بعد دقيقة يصبح الرابط: `https://USERNAME.github.io/REPO/`
4. في Firebase: **Authentication ← Settings ← Authorized domains ← Add domain** وأضف `USERNAME.github.io`.

## 3) التثبيت على الهاتف
- **Android (Chrome):** افتح الرابط ← زر «تثبيت التطبيق» أو القائمة ⋮ ← Install app.
- **iPhone (Safari):** زر المشاركة ← Add to Home Screen.

## ملاحظات
- التسجيل وتسجيل الدخول أول مرة يحتاجان إنترنت؛ بعدها يعمل التطبيق دون اتصال وتتم المزامنة تلقائيًا عند عودته.
- الصور تُضغط وتُحفظ داخل قاعدة البيانات (لا حاجة لـ Firebase Storage).
- عند تغيير أي ملف لاحقًا، غيّر `V` في `sw.js` (مثلًا `gymtrack-v2`) ليصل التحديث للهواتف.
- كل قاعة معزولة عن غيرها بقواعد الأمان في `firestore.rules`.
