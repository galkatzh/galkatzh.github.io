// Reads papers.bib the same way the website does and reports problems as warnings
// on the GitHub Actions run. It never fails the deploy: the site skips an entry it
// cannot read, so a typo hides one paper instead of taking the site down.
const fs = require('fs');
const path = require('path');
const BibTeX = require(path.join(__dirname, '..', 'assets', 'js', 'bibtex.js'));

const file = process.argv[2] || 'papers.bib';
const { entries, problems } = BibTeX.parse(fs.readFileSync(file, 'utf8'));

for (const e of entries) {
  for (const f of ['title', 'author', 'year']) {
    if (!e.fields[f]) problems.push({ line: e.line, message: `@${e.type}{${e.key}} has no ${f}` });
  }
}
for (const p of problems) {
  console.log(`::warning file=${file},line=${p.line}::${p.message.replace(/\n/g, ' ')}`);
}
console.log(`${file}: ${entries.length} entries, ${problems.length} problem(s).`);
