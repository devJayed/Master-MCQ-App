const { randomBytes } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

for (const workspace of ['api', 'web']) {
  const directory = path.join(root, 'apps', workspace);
  const destination = path.join(directory, '.env');
  let contents = readFileSync(path.join(directory, '.env.example'), 'utf8');

  if (workspace === 'api') {
    contents = contents.replace(
      /^JWT_ACCESS_SECRET=.*$/m,
      `JWT_ACCESS_SECRET=${randomBytes(48).toString('hex')}`
    );
  }

  try {
    writeFileSync(destination, contents, { flag: 'wx', mode: 0o600 });
    console.log(`Created apps/${workspace}/.env`);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log(`Kept existing apps/${workspace}/.env`);
  }
}

console.log(
  '\nStart MongoDB at mongodb://127.0.0.1:27017 or set MONGODB_URI in apps/api/.env.\n' +
    'Then run npm run dev (npm.cmd run dev in Windows PowerShell).\n' +
    'SMTP is needed for email features; Cloudinary is needed for image uploads.'
);
