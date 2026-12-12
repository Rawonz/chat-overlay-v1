// CI: otomatik güncellemenin bakacağı depoyu derlenen depo olarak ayarlar
const fs = require('fs');
const [owner, repo] = String(process.env.GITHUB_REPOSITORY || '').split('/');
if (!owner || !repo) process.exit(0);
const pkg = require('../package.json');
pkg.updateRepo = `${owner}/${repo}`;
pkg.build.publish = { provider: 'github', owner, repo };
fs.writeFileSync(require.resolve('../package.json'), JSON.stringify(pkg, null, 2));
