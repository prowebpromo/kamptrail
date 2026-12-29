'use strict';
// Directory tables on a phone. legal.css stacks table cells under 600 px, and .kt-listings keeps a 640 px minimum
// width, so long cells were cut off and a stacked cell did not say which column it came from.
// The release build adds the column name to each cell and lets the cells wrap. The rules ship inside the page, next
// to the attributes they need, so a cached stylesheet can never show one without the other.
const STYLE = '<style>@media(max-width:600px){.kt-listings{min-width:0}.kt-listings caption{display:block}' +
  '.kt-listings thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}' +
  '.kt-listings tbody tr{border-bottom:1px solid #d5dfd1;padding:12px 0}' +
  '.kt-listings tbody th,.kt-listings tbody td{border:0;padding:2px 0;overflow-wrap:anywhere}' +
  '.kt-listings td[data-label]::before{content:attr(data-label) ": ";font-weight:600}}</style>';
const text = html => html.replace(/<[^>]+>/g, '').trim();
function phoneTables(html) {
  if (!html.includes('<table class="kt-listings">')) return html;
  const out = html.replace(/<table class="kt-listings">[\s\S]*?<\/table>/g, table => {
    const names = [...table.match(/<thead>([\s\S]*?)<\/thead>/)[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => text(m[1]));
    return table.replace(/<tr><th scope="row">[\s\S]*?<\/tr>/g, row => {
      let i = 0;
      const labelled = row.replace(/<td>/g, () => `<td data-label="${names[++i]}">`);
      if (i !== names.length - 1) throw new Error(`A table row has ${i + 1} cells under ${names.length} columns: ${text(row).slice(0, 80)}`);
      return labelled;
    });
  });
  return out.replace('</head>', STYLE + '\n</head>');
}
module.exports = {phoneTables};
