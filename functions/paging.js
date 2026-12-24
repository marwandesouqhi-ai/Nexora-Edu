'use strict';
/** Every page of a query, one after the other, so a long list is never cut at a fixed size. */
async function* pagesOf(query, size = 300) {
  let page = query.limit(size);
  for (;;) {
    const { docs } = await page.get();
    if (docs.length) yield docs;
    if (docs.length < size) return;
    page = query.startAfter(docs[docs.length - 1]).limit(size);
  }
}

async function allDocs(query, size) {
  const out = [];
  for await (const docs of pagesOf(query, size)) out.push(...docs);
  return out;
}

module.exports = { pagesOf, allDocs };
