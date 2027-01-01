import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import blog from './plivex-blog.mjs'

test('all linked guides are static, canonical and in the sitemap', () => {
  const pages = new Map()
  blog().generateBundle.call({emitFile({fileName, source}) {
    if(fileName.endsWith('.html')) pages.set('/'+fileName.replace(/index\.html$/, ''), source)
  }})
  assert.equal(pages.size, 87)
  const sitemap = readFileSync('public/sitemap.xml','utf8')
  for (const [path,html] of pages) {
    const url = 'https://www.plivex.in'+path
    assert.ok(sitemap.includes('<loc>'+url+'</loc>'))
    assert.ok(html.includes('rel="canonical" href="'+url+'"'))
    assert.equal(JSON.parse(html.match(/ld\+json">(.*?)<\/script>/)[1]).url, url)
    if (path.startsWith('/blog/')) assert.ok(pages.get('/blog/').includes('href="'+path+'"'))
    for (const [,link] of html.matchAll(/href="(\/blog\/[^"]*)"/g)) assert.ok(pages.has(link))
  }
})

import { tools } from '../public/plivex-tools.mjs'
import { directory, templates } from './plivex-directory.mjs'
import { products, industries, regions } from '../src/components/landing/catalog.mjs'

test('directory links, downloads and product references resolve', () => {
  const pages = directory()
  assert.equal(products.length,15)
  assert.equal(industries.length,26)
  assert.equal(regions.length,7)
  assert.equal(Object.keys(templates).length,10)
  for (const html of pages.values()) {
    for (const [,path] of html.matchAll(/href="(\/(?:learn|explore|academy|tools|solutions|trust)\/[^"#]*)/g)) {
      if(path.endsWith('.csv')) assert.ok(templates[path.slice(7,-4)])
      else assert.ok(pages.has(path),path)
    }
  }
})
test('calculator examples and invalid denominators', () => {
  const answers = [80,80,400,80,120,100/6,6,118,2000,2002,5,78,400,500,2002,5,5,NaN,80,5]
  assert.equal(tools.length,answers.length)
  tools.forEach(([name,,,solve],i)=>{
    const value=solve(100,20,2)
    assert.ok(Number.isNaN(answers[i]) ? Number.isNaN(value) : Math.abs(value-answers[i])<1e-8,name)
  })
  assert.ok(!Number.isFinite(tools[1][3](0,1)))
  assert.equal(tools[17][3](2,10),20)
})

test('each area has a distinct Academy lesson and Hindi summary', () => {
  const pages = directory()
  const paths = new Set()
  for (const [id] of products) {
    const path = pages.get('/explore/'+id+'/').match(/href="(\/learn\/[^"]+)"/)[1]
    assert.ok(pages.get('/academy/').includes(path))
    assert.match(pages.get(path), /id="hindi" lang="hi">[\s\S]*[\u0900-\u097f]/)
    paths.add(path)
  }
  assert.equal(paths.size,products.length)
})

import { novaArticles, businessArticles } from './plivex-editorial.mjs'
test('enterprise audiences link to product detail and both editorial series cover every category', () => {
  const source = readFileSync('src/components/landing/BusinessAudience.jsx','utf8')
  for (const key of ['inventory','people','money','access']) {
    assert.ok(source.includes('"'+key+'"'))
    assert.ok(directory().has('/explore/'+key+'/'))
  }
  for (const [series, count] of [[novaArticles,15],[businessArticles,12]]) {
    assert.equal(new Set(series.map(row=>row[1])).size,count)
    assert.equal(new Set(series.map(row=>row[2])).size,count)
  }
})
