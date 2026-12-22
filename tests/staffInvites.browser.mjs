import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'

const origin = 'http://127.0.0.1:4277'
const site = 'dist/staff-invite-fixture'
const screenshots = join(tmpdir(), 'mr-brush-staff-invites')
const executablePath = process.argv.find(arg => arg.startsWith('--chromium-executable='))?.split('=')[1]
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key' }, stdio: 'inherit',
})
let language = 'en', used = false
const uid = '00000000-0000-4000-8000-000000000001'
const profile = { id: uid, display_id: 'C9000', role: 'cleaner', full_name: 'Fixture Cleaner', company_id: uid, tutorial_seen_at: '2026-12-22' }
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const session = { access_token: encode({alg:'HS256'}) + '.' + encode({sub:uid, exp:2000000000}) + '.fixture',
  refresh_token:'fixture', expires_at:2000000000, expires_in:3600, token_type:'bearer', user:{id:uid,aud:'authenticated',role:'authenticated'} }
const server = createServer(async (req,res) => {
  const url = new URL(req.url, origin)
  const json = (value,status=200) => {res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(value))}
  try {
    if (url.pathname === '/functions/v1/staff-signup') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      if(body.action === 'forgot') return json({ok:true})
      if(used) return json({ok:false,error:'invalid_request'},400)
      if(body.action === 'check') return json({ok:true,kind:'personal',language})
      if(body.action === 'create') { used=true; return json({display_id:'C9000'}) }
    }
    if(url.pathname === '/auth/v1/token') return json(session)
    if(url.pathname === '/auth/v1/user') return json(session.user)
    if(url.pathname === '/rest/v1/profiles') return json(req.headers.accept?.includes('object') ? profile : [profile])
    if(url.pathname.endsWith('/get_my_contact')) return json({setup_complete:true})
    if(url.pathname.endsWith('/get_my_profile_photo')) return json(null)
    if(url.pathname.startsWith('/rest/')) return json([])
    const file = url.pathname.split('/').at(-1).includes('.') ? url.pathname : '/index.html'
    const types = {html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',json:'application/json'}
    res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)] ?? 'application/octet-stream'})
    res.end(await readFile(site+file))
  } catch { if(!res.headersSent) res.writeHead(500); res.end() }
})
await new Promise(resolve=>server.listen(4277,'127.0.0.1',resolve))
await mkdir(screenshots,{recursive:true})
const headings={en:'Create your staff account',es:'Crea tu cuenta de personal',pt:'Cria a tua conta de colaborador'}
try {
  for(const [name,engine,device] of [['chromium',chromium,devices['Pixel 7']],['webkit',webkit,devices['iPhone 13']]]) {
    const browser=await engine.launch(name==='chromium' && executablePath ? {executablePath} : {})
    try {
      for(language of ['en','es','pt']) {
        used=false
        const ctx=await browser.newContext(device)
        await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4277(?:\/|$))https?:\/\//,route=>route.abort())
        const page=await ctx.newPage()
        await page.goto(origin+'/join/abcdefghijklmnopqrstuv')
        await page.getByRole('heading',{name:headings[language]}).waitFor()
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        await page.screenshot({path:join(screenshots,name+'-'+language+'.png'),fullPage:true})
        await page.locator('[name=full_name]').fill('Fixture Cleaner')
        await page.locator('[name=phone]').fill('07700900123')
        await page.locator('[name=area]').fill('London')
        await page.locator('[name=password]').fill('Synthetic-test-pass!')
        await page.locator('[name=confirm]').fill('Synthetic-test-pass!')
        await page.locator('[name=consent]').check()
        await page.locator('form button[type=submit], form button:not([type])').last().click()
        await page.getByText('C9000',{exact:true}).waitFor()
        await page.screenshot({path:join(screenshots,name+'-'+language+'-success.png'),fullPage:true})
        await page.reload()
        await page.getByRole('alert').waitFor()
        await ctx.close()
        console.log(name,language,'passed')
      }
    } finally { await browser.close() }
  }
} finally {server.close()}
console.log(screenshots)
