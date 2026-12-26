// npm run deploy: builds the site and publishes it, with the current saved design, to the gh-pages branch
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
const read = (cmd) => execSync(cmd, { encoding: 'utf-8' }).trim();

if (!fs.existsSync('.git')) throw new Error('Run this from the HouseBuilder folder.');
const remote = read('git remote get-url origin');
const [name, email] = [read('git config user.name'), read('git config user.email')];

run('npm run build');
// GitHub would otherwise run the files through Jekyll
fs.writeFileSync('dist/.nojekyll', '');
fs.rmSync('dist/.git', { recursive: true, force: true });
run('git init -q -b gh-pages', 'dist');
run('git add -A', 'dist');
run(`git -c user.name="${name}" -c user.email="${email}" commit -q -m "Publish site"`, 'dist');
// The branch only ever holds the latest build
run(`git push --force "${remote}" gh-pages`, 'dist');
fs.rmSync('dist/.git', { recursive: true, force: true });
