import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'
import { strings } from '../src/lib/i18n/index.ts'

const origin = 'http://127.0.0.1:4277'
const site = await mkdtemp(join(tmpdir(), 'mr-brush-staff-fixture-'))
const screenshots = join(tmpdir(), 'mr-brush-staff-invites')
const executablePath = process.argv.find(arg => arg.startsWith('--chromium-executable='))?.split('=')[1]
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key', VITE_TURNSTILE_SITE_KEY: 'fixture-site-key' }, stdio: 'inherit',
})
let language = 'en', used = false, resetMode = false, inviteRows = [], password = 'Synthetic-test-pass!', forgotIds = [], resetRequests = 0
const uid = '00000000-0000-4000-8000-000000000001'
const boss = '00000000-0000-4000-8000-000000000002'
const inactiveContact = '00000000-0000-4000-8000-000000000003'
const linkedContact = '00000000-0000-4000-8000-000000000004'
const profile = { id: uid, display_id: 'C9000', role: 'cleaner', full_name: 'Fixture Cleaner', company_id: uid, tutorial_seen_at: '2026-12-22' }
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const supervisor = { ...profile, id: boss, role: 'supervisor', display_id: 'S9000', full_name: 'Fixture Supervisor' }
const session = { access_token: encode({alg:'HS256'}) + '.' + encode({sub:uid, exp:2000000000}) + '.fixture',
  refresh_token:'fixture', expires_at:2000000000, expires_in:3600, token_type:'bearer', user:{id:uid,aud:'authenticated',role:'authenticated'} }
const bossSession = { ...session, access_token: encode({alg:'HS256'}) + '.' + encode({sub:boss, exp:2000000000}) + '.fixture', user:{...session.user,id:boss} }
const server = createServer(async (req,res) => {
  const url = new URL(req.url, origin)
  const json = (value,status=200) => {res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(value))}
  try {
    const readBody = async () => { const chunks=[]; for await (const part of req) chunks.push(part); return JSON.parse(Buffer.concat(chunks)) }
    const owner = req.headers.authorization?.includes(encode({sub:boss, exp:2000000000})) ? supervisor : profile
    if (url.pathname.endsWith('/staff_invite_permissions')) return json({can_shared:true,can_reset_supervisors:true})
    if (url.pathname.endsWith('/supervisor_list_staff_invites')) return json(inviteRows)
    if (url.pathname.endsWith('/supervisor_unassigned_new_staff')) return json([{profile_id:uid,display_id:'C9000',full_name:'Fixture Cleaner',right_to_work_recorded:false,english_level:3,english_level_source:'self'}])
    if (url.pathname.endsWith('/supervisor_cover_contacts')) {
      assert.equal((await readBody()).p_pool,true)
      return json([
        {id:inactiveContact,profile_id:null,full_name:'Inactive cover contact',active:false},
        {id:linkedContact,profile_id:uid,full_name:'Already linked contact',active:true},
      ])
    }
    if (url.pathname.endsWith('/supervisor_create_staff_invite')) {
      const args=await readBody(); assert.equal(args.p_kind,'personal')
      assert.equal(args.p_pool_id,inactiveContact)
      inviteRows=[{id:uid,kind:'personal',state:'active',label:args.p_label,uses:0,max_uses:1,expires_at:'2027-01-01',signups:[]}]
      return json({id:uid,token:'abcdefghijklmnopqrstuv',expires_at:'2027-01-01'})
    }
    if (url.pathname.endsWith('/supervisor_cancel_staff_invite')) {
      assert.equal((await readBody()).p_invite_id,uid); inviteRows[0].state='cancelled'; return json(null)
    }
    if (url.pathname.endsWith('/supervisor_create_reset_link')) {
      assert.equal((await readBody()).p_profile_id,uid); resetRequests++
      return json({id:uid,token:'zzzzzzzzzzzzzzzzzzzzzz',expires_at:'2027-01-01',language,display_id:'C9000',full_name:'Fixture Cleaner'})
    }
    if (url.pathname === '/functions/v1/staff-signup') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      if(body.action === 'forgot') { forgotIds.push(body.display_id); return json({ok:true}) }
      if(used) return json({ok:false,error:'invalid_request'},400)
      if(body.action === 'check') return json({ok:true,kind:resetMode?'reset':'personal',language,display_id:'C9000'})
      if(body.action === 'create') { used=true; password=body.password; return json({display_id:'C9000'}) }
      if(body.action === 'reset') { used=true; password=body.password; return json({ok:true}) }
    }
    if(url.pathname === '/auth/v1/token') { const args=await readBody(); if(args.password!==password) return json({message:'Invalid credentials'},400); return json(session) }
    if(url.pathname === '/auth/v1/user') { if(req.method==='PUT') password=(await readBody()).password; return json(owner===supervisor?bossSession.user:session.user) }
    if(url.pathname === '/rest/v1/profiles') { const target=url.searchParams.get('id')==='eq.'+uid?profile:owner; return json(req.headers.accept?.includes('object') ? target : [profile]) }
    if(url.pathname.endsWith('/get_my_contact')) return json({setup_complete:true})
    if(url.pathname.endsWith('/get_my_profile_photo')) return json(null)
    if(url.pathname.startsWith('/rest/')) return json([])
    const file = url.pathname.split('/').at(-1).includes('.') ? url.pathname : '/index.html'
    const types = {html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',json:'application/json'}
    res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)] ?? 'application/octet-stream'})
    res.end(await readFile(site+file))
  } catch { if(!res.headersSent) res.writeHead(500); res.end() }
})
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4277,'127.0.0.1',resolve)})
await mkdir(screenshots,{recursive:true})
async function context(browser,device,lang,auth) {
  const ctx=await browser.newContext(device)
  await ctx.routeWebSocket(/.*/, route=>route.close())
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4277(?:\/|$))https?:\/\//,route=>route.abort())
  await ctx.addInitScript(({lang,auth})=>{
    localStorage.setItem('mr_brush_lang',lang)
    if(auth && !sessionStorage.getItem('fixture')) {
      localStorage.setItem('sb-127-auth-token',JSON.stringify(auth))
      sessionStorage.setItem('fixture','1')
    }
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.fixtureClipboard=value}}})
  },{lang,auth})
  return ctx
}
async function supervisorFlow(browser,device,name,lang) {
  inviteRows=[]
  const t=strings[lang], ctx=await context(browser,device,lang,bossSession)
  const page=await ctx.newPage()
  page.setDefaultTimeout(10000)
  const button=key=>page.getByRole('button',{name:t[key],exact:true})
  try {
    await page.goto(origin+'/supervisor/workers')
    await page.getByText(t.invite_rtw,{exact:true}).waitFor()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-needs-site.png'),fullPage:true})
    await button('invite_title').click()
    let help=page.locator('details').filter({has:page.getByText(t.invite_how,{exact:true})})
    assert.equal(await help.getAttribute('open'),null)
    await help.locator('summary').click()
    await help.getByText(t.invite_how_for,{exact:true}).waitFor()
    await button('invite_close').click()
    await button('invite_title').click()
    help=page.locator('details').filter({has:page.getByText(t.invite_how,{exact:true})})
    await help.getByText(t.invite_how_for,{exact:true}).waitFor()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-invite-help.png'),fullPage:true})
    await help.locator('summary').click()
    await button('invite_close').click()
    await button('invite_title').click()
    assert.equal(await help.getAttribute('open'),null)
    const kind = page.locator('section').filter({has:page.getByRole('heading',{name:t.invite_title,exact:true})}).locator('select').first()
    await kind.selectOption('shared')
    await help.locator('summary').click()
    await help.getByText(t.invite_how_shared,{exact:true}).waitFor()
    await kind.selectOption('personal')
    assert.equal(await help.getAttribute('open'),null)
    await kind.selectOption('shared')
    await help.getByText(t.invite_how_shared,{exact:true}).waitFor()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-shared-help.png'),fullPage:true})
    await kind.selectOption('personal')
    const pool=page.locator('[name=pool_id]')
    await pool.selectOption(inactiveContact)
    assert.equal(await pool.inputValue(),inactiveContact)
    assert.equal(await pool.locator('option[value="'+linkedContact+'"]').count(),0)
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-inactive-cover-contact.png'),fullPage:true})
    await page.locator('[name=label]').fill('Fixture invitation')
    await button('invite_create').click()
    await button('invite_copy').click()
    await button('invite_copied').waitFor()
    assert.equal(await page.evaluate(()=>window.fixtureClipboard),'https://app.mrbrushandco.co.uk/join/abcdefghijklmnopqrstuv')
    await button('invite_close').click()
    await button('invite_list').click()
    await page.getByText('Fixture invitation',{exact:true}).waitFor()
    await button('invite_cancel').click()
    await page.getByText(t.invite_cancelled,{exact:true}).waitFor()
    await page.locator('a[href="/supervisor/workers/'+uid+'"]').filter({hasText:'Fixture Cleaner'}).first().click()
    await page.waitForURL('**/supervisor/workers/'+uid)
    const reset=page.locator('section').filter({has:page.getByRole('heading',{name:t.invite_reset,exact:true})})
    await reset.getByRole('heading',{name:t.invite_reset,exact:true}).waitFor()
    await reset.getByText(t.invite_how,{exact:true}).click()
    await reset.getByText(t.invite_how_for,{exact:true}).waitFor()
    await page.reload()
    await reset.getByText(t.invite_how_for,{exact:true}).waitFor()
    await reset.getByRole('button',{name:t.invite_create,exact:true}).click()
    await reset.getByRole('button',{name:t.invite_copy,exact:true}).click()
    await reset.getByRole('button',{name:t.invite_copied,exact:true}).waitFor()
    assert.equal(await page.evaluate(()=>window.fixtureClipboard),'https://app.mrbrushandco.co.uk/join/zzzzzzzzzzzzzzzzzzzzzz')
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-reset-link.png'),fullPage:true})
  } finally {await ctx.close()}
}
async function passwordFlow(browser,device,name,lang) {
  const t=strings[lang],ctx=await context(browser,device,lang)
  const page=await ctx.newPage()
  page.setDefaultTimeout(10000)
  try {
    resetMode=true;used=false
    await page.goto(origin+'/join/zzzzzzzzzzzzzzzzzzzzzz')
    await page.getByRole('heading',{name:t.invite_reset_title}).waitFor()
    assert.equal(await page.locator('[name=full_name]').count(),0)
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-reset-form.png'),fullPage:true})
    await page.locator('[name=password]').fill('Reset-test-password!')
    await page.locator('[name=confirm]').fill('Reset-test-password!')
    await page.getByRole('button',{name:t.invite_reset_title,exact:true}).click()
    await page.waitForURL('**/cleaner/home')
    assert.equal(password,'Reset-test-password!')
    await page.goto(origin+'/join/zzzzzzzzzzzzzzzzzzzzzz')
    await page.getByText(t.invite_invalid,{exact:true}).waitFor()
    await page.goto(origin+'/cleaner/profile')
    await page.getByRole('button',{name:t.invite_change,exact:true}).click()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-change-password.png'),fullPage:true})
    await page.locator('[name=current]').fill('Reset-test-password!')
    await page.locator('[name=password]').fill('Changed-test-password!')
    await page.locator('[name=confirm]').fill('Changed-test-password!')
    await page.locator('form').filter({has:page.locator('[name=current]')}).getByRole('button',{name:t.invite_change,exact:true}).click()
    await page.getByText(t.invite_changed,{exact:true}).waitFor()
    assert.equal(password,'Changed-test-password!')
    for(const id of ['C9000','C9999']) {
      await page.goto(origin+'/forgot-password')
      await page.locator('[name=display_id]').fill(id)
      await page.getByRole('button',{name:t.invite_forgot_submit,exact:true}).click()
      await page.getByText(t.invite_forgot_done,{exact:true}).waitFor()
    }
    assert.deepEqual(forgotIds.slice(-2),['C9000','C9999'])
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-forgot.png'),fullPage:true})
  } finally {resetMode=false;await ctx.close()}
}
const headings={en:'Create your staff account',es:'Crea tu cuenta de personal',pt:'Cria a tua conta de colaborador'}
try {
  for(const [name,engine,device] of [['chromium',chromium,devices['Pixel 7']],['webkit',webkit,devices['iPhone 13']]]) {
    const browser=await engine.launch(name==='chromium' && executablePath ? {executablePath} : {})
    try {
      for(language of ['en','es','pt']) {
        used=false
        const ctx=await browser.newContext(device)
  await ctx.routeWebSocket(/.*/, route=>route.close())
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
        await page.locator('[name=confirm]').fill('Mismatch-test-pass!')
        await page.locator('[name=consent]').check()
        await page.locator('form button[type=submit], form button:not([type])').last().click()
        await page.getByText(strings[language].invite_mismatch,{exact:true}).waitFor()
        assert.equal(used,false)
        await page.locator('[name=confirm]').fill('Synthetic-test-pass!')
        await page.locator('form button[type=submit], form button:not([type])').last().click()
        await page.getByText('C9000',{exact:true}).waitFor()
        await page.screenshot({path:join(screenshots,name+'-'+language+'-success.png'),fullPage:true})
        await page.getByText(strings[language].profile_add_photo,{exact:true}).waitFor()
        await page.getByRole('link',{name:strings[language].invite_continue,exact:true}).click()
        await page.waitForURL('**/cleaner/home')
        await page.getByText(strings[language].invite_site_soon,{exact:true}).waitFor()
        await page.screenshot({path:join(screenshots,name+'-'+language+'-empty-home.png'),fullPage:true})
        await page.goto(origin+'/join/abcdefghijklmnopqrstuv')
        await page.getByRole('alert').waitFor()
        await ctx.close()
        await supervisorFlow(browser,device,name,language)
        await passwordFlow(browser,device,name,language)
        console.log(name,language,'passed')
      }
    } finally { await browser.close() }
  }
} finally {server.close()}
console.log(screenshots)
