import { novaArticles, businessArticles } from './plivex-editorial.mjs'
import { directory, templates } from './plivex-directory.mjs'
import { guides } from '../src/components/landing/guides.mjs'

const articles = [...novaArticles, ...businessArticles, ...guides]
const origin = 'https://www.plivex.in'
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
export function renderGuide(entry) {
  const [slug, category, title, intro, example, review] = entry || [
    '', 'Business guides', 'Plivex field guide', 'Practical answers for owners and teams using Plivex, from your first question for Nova AI to your next stock count.'
  ]
  const path = '/blog/' + (slug ? slug + '/' : '')
  const url = origin + path
  const schema = { '@context':'https://schema.org', '@type':slug ? 'BlogPosting' : 'Blog', headline:title, description:intro, url, author:{ '@type':'Organization', name:'Plivex', url:origin } }
  const cards = list => list.filter(item => item !== entry).map(([id,label,heading]) =>
    '<a href="/blog/'+id+'/"><small>'+escape(label)+'</small>'+escape(heading)+'</a>').join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} | Plivex</title><meta name="description" content="${escape(intro)}"><link rel="canonical" href="${url}">
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<','\\u003c')}</script>
<style>body{margin:auto;padding:24px;max-width:1060px;color:#102347;background:#f7faff;font:17px/1.65 system-ui}nav,section{display:flex;gap:16px;flex-wrap:wrap}nav a:first-child{margin-right:auto;font-weight:900}a,small{color:#1749d8;font-weight:650}article{max-width:690px;margin:7vh auto}h1{font-size:clamp(34px,5vw,56px);letter-spacing:-.045em;line-height:1.08;margin:16px 0}h2{font-size:22px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))}section a{padding:22px;border:1px solid #dbe5f7;border-radius:18px;background:white;color:inherit;text-decoration:none}section a:hover{border-color:#1749d8}small{display:block;margin-bottom:8px}</style></head>
<body><nav><a href="/">Plivex</a><a href="/explore/">Products</a><a href="/academy/">Academy</a><a href="/blog/">Guides</a><a href="/register">Start free</a></nav>
<main><article><small>${escape(category)}</small><h1>${escape(title)}</h1><p>${escape(intro)}</p>
${slug ? '<h2>Work through an example</h2><p>'+escape(example)+'</p><h2>Before you finish</h2><p>'+escape(review)+'</p>' : ''}
<p>Feature availability depends on your country and <a href="/pricing">plan</a>.</p></article>
${entry ? '<h2>Keep reading</h2><section>'+cards([articles[(articles.indexOf(entry)+1)%articles.length],articles[(articles.indexOf(entry)+2)%articles.length]])+'</section><p><a href="/blog/">All guides →</a></p>' :
  '<h2 id="nova">Nova AI · Business decisions</h2><p>Illustrative scenarios for human review. Check which channels and integrations your workspace supports.</p><section>'+cards(novaArticles)+'</section><h2>Operating a business</h2><section>'+cards(businessArticles)+'</section><h2>Workflow and country guides</h2><section>'+cards(guides)+'</section>'}</main></body></html>`
}

export default function blog() {
  const pages = new Map([undefined, ...articles].map(entry => [
    '/blog/' + (entry ? entry[0]+'/' : ''), renderGuide(entry)
  ]))
  for (const [path, html] of directory()) pages.set(path, html)
  const downloads = new Map(Object.entries(templates).map(([key, header]) => ['/tools/'+key+'.csv', header+'\r\n']))
  return {
    name:'plivex-guides',
    generateBundle() {
      for (const [path,source] of downloads) this.emitFile({type:'asset', fileName:path.slice(1), source})
      for (const [path,source] of pages) this.emitFile({type:'asset', fileName:path.slice(1)+'index.html', source})
    },
    configureServer(server) {
      server.middlewares.use((req,res,next) => {
        const path = req.url.split('?')[0]
        if (downloads.has(path)) {
          res.setHeader('Content-Type','text/csv; charset=utf-8')
          return res.end(downloads.get(path))
        }
        const html = pages.get(path)
        if (!html) return next()
        res.setHeader('Content-Type','text/html; charset=utf-8')
        res.end(html)
      })
    }
  }
}
