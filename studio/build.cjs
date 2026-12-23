// Copy only public assets into the deployment directory.
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname, out = path.join(root, 'dist');
const files = ['index.html','styles.css','app.mjs','model.mjs','vendor/supabase.js','vendor/SUPABASE-LICENSE'];
for (const file of files) {
  const dest = path.join(out, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(root, file), dest);
}
console.log('Studio static build ready: ' + files.length + ' files');
