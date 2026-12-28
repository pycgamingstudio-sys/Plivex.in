import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import blog from './plivex-blog.mjs'

test('all linked guides are static, canonical and in the sitemap', () => {
  const pages = new Map()
  blog().generateBundle.call({emitFile({fileName, source}) {
    pages.set('/'+fileName.replace(/index\.html$/, ''), source)
  }})
  assert.equal(pages.size, 18)
  const sitemap = readFileSync('public/sitemap.xml','utf8')
  for (const [path,html] of pages) {
    const url = 'https://www.plivex.in'+path
    assert.ok(sitemap.includes('<loc>'+url+'</loc>'))
    assert.ok(html.includes('rel="canonical" href="'+url+'"'))
    assert.equal(JSON.parse(html.match(/ld\+json">(.*?)<\/script>/)[1]).url, url)
    assert.ok(pages.get('/blog/').includes('href="'+path+'"'))
    for (const [,link] of html.matchAll(/href="(\/blog\/[^"]*)"/g)) assert.ok(pages.has(link))
  }
})
