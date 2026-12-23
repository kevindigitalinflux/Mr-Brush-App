import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'
import { strings } from '../src/lib/i18n/index.ts'

const fixtureFlags = {"gb": "iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAMAAABevo0zAAAAM1BMVEX///+6w9fzytGrtc3WTWM3UInxxMvIEC4BIWnAyNqqtc22wNT0ztTs7vT109n88fPO1OI8OV3ZAAABE0lEQVRIx+3XtxaDMAwF0AfBlFD//2tDDbasYnIYMvAGBpd7WJAEihJbWlezeQHVHuDNn3EZumI5MWvrQyNt0Oe2wyppgSEHlIVB6qBrkYdCRhcoqYEcV7smWnRpoItepnE1lg2VlECWq1dQJ3lQ4A5QIzlQ5E5QJmNQ4XxQIimociHIkyFocBTkyN4He4ObwYZm6jEO5Zxh3C95IMKdfoquIyUeeE8ugdXNecAH/AX8/y+FKw5b9hLBgN/iwRWHuHzB79c5LV9kNy5fKtdxBVYnYXBsC9BIGJzQpGQSBie2UYmEwSmNnidhcOoowpEwOGNYiklE3MVxjpCtxSUMnIQ0uKSR2CctLnFoP0mLS/6tOMgPj+pDAxFVOjwAAAAASUVORK5CYII=", "es": "iVBORw0KGgoAAAANSUhEUgAAAFAAAAA1CAMAAADh9px2AAAA3lBMVEX6vQCtFRnnkwabMRKZPA30tQH4uwGXKhDuswC+OxmrqKnjqQOuAyOcSQZ6bh+2TQ6bXAjFlwrvrQTSpyHnnQWzpXigIBCqoY5EZHlqbkeKVBK6ZCKHLxKoggWrWl/Sr0qUFBe8jKamiSDTnhKfUzLjsh/OWwo8MHOrcA6sKxiRdAmyXUfSZauEf1KvjHjccwvLhg+1rZixCiCjFB9BWGODIA7Zggeynaf5vwtvf2zJfwarbly2GxyyiwSuREt5G02qMkCjgCmvl4dxRwB7XgClO0cQP5Wpdl68fpO9fp8nzyHlAAABfklEQVRYw+3Wx26DQBAG4MVb6RhMM8Vg494r7o5byvu/UC5RTrktUpSI/7aXTzPSzGqAUHBACZZgCf4PsFJwwF9OtVBtyyxNbm+L4nDLauFIlq2WXFC300BfXBUxmFZJIWBPWTiC03ccRS+maxktIUWUOmjPj5m6iIFsDAbGQDNmANT2JifY6+HKxkAhzXpXyyKzqMUHsijCupKslaEkTdwbO0W8A2nbRFfu92T4no5SlzXsNp9H5jbRk8djPcxHo9xlDYkT3JxfxL6iackwl0apKwh9EXMtyTF+24jrgZZ0L+lH6naCuN/hqlC8HTr6Mgy7q1Us5W5NlPgqBDhWpnVKw+7q1TFUVFs8+caGiOcJqUMIl90LRQiyRnyscYmduU3qEEIEVUNTEWtIAeYemy9QrSNkco+N3Gwyg0KIMlWAKsKnJuemjH2/aYYUoskTITizfM3nA33PGwM5yMa73SGrgKrnedyfLAEAYGYy/P36zRR+OZTnXAmWYAn+lE9C+ywNWkwjFAAAAABJRU5ErkJggg==", "pt": "iVBORw0KGgoAAAANSUhEUgAAAFAAAAA1CAMAAADh9px2AAAA+VBMVEX/AAAAZgD////8AAABYgDY1wD3AQDf3gD6+vvR0QLpBABbfL7BxgCwvgCZsADZfADueXd5nwJslgCSqQCiuADv7gAAXADIzQDyGQ/zOjfdZVDWvAA4fQDn5wDBYgDvgX/vTkvJUgDeXUHTjwC/hADOggisvN7mOAHdUALXpgDUxQDBrwPMdQDTmgDrXFdzj8eEogDZhwDUZgDZbQDZrwC5iVS5ewDdgldViQDfXwDG0eiVqtXsamX8/ADcIgCii1neeWLRoQDMjlTLwgD//wC3ngDXnHzb4vDst7XrpqPi6PTTqljfxlmmtWbKtFIYbACDfUWaeVTIRABJHBxHAAACP0lEQVRYw+3WV5PaMBAAYIEsyXKv2NjY2Mamdwh3cNxxhevp///HRE6YvGYieEhm2NHo8Zu1tdIuqPwhwN/GGTyDZ/BfBAV8QlCoWJb9uFhL8CSgYKmIUOUhRLS3xseDlwpRp42a1pIkPSTLzrGgHakNgaWptVhycN0ni+NAJ9p9+1DG/f0FiyC4j2ZHgILlqVmcYghxHJd7GgcDGvODNvG0LM/Z4eI8Lz85z4PhgxJDTrCGrvduNpz79Xq9KNjmzxfZ99wbSHygYFEPRWMAmuIhDADGo1mP3HBmqCHkKgkDq9WqLIvVaglKQEI6Z4aeZnpRAg9g9QBCuOxhLvALmlqOl6XdEmy3S7CbBuGdPupLXOAlpaptZqtVs331dsVW21itguEoROiGC5wqdq0mZEXRnEw2sryRJ0ZRBBhLd96KL0OkUGeaQNhsy+JkIsptA8LxsBX2vZTvUIhmaSorG4P9vs2GbVsAti19MUIS5yk7QkUIAEgOZSPWAbjo+XgZYt46rFWEHfQ7L7/K5rXj44/XYYfMOAu7EdkOpfX5UH8Rn5/FV304TwbXe4o6vHdZQZ5jfk3vdJgYRgL0UcoSdPe8d7lSMani2Je73wl1b1sDqrgx/wNru6pC0Oetzx4s6G/f+4g+RI+QHxQcV2uYpvnp6fb26b3QF92eO4NH9RQzUsqeUrNbrInC7pLMj+16DZU45s+u5+tLMro5UV9GSr9PUK+LTzM5CNZUHehrCZ9ytoEnnG3OA+cZPIP/D/gDi5JASRpy9TcAAAAASUVORK5CYII="}
const origin = 'http://127.0.0.1:4277'
const site = await mkdtemp(join(tmpdir(), 'mr-brush-staff-fixture-'))
const screenshots = join(tmpdir(), 'mr-brush-staff-invites-round3')
const executablePath = process.argv.find(arg => arg.startsWith('--chromium-executable='))?.split('=')[1]
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key', VITE_TURNSTILE_SITE_KEY: 'fixture-site-key' }, stdio: 'inherit',
})
let replacementSignup = false
let manager = true, supervisorSignup = false, pending = true, assigned = [], authCalls = 0
let language = 'en', used = false, resetMode = false, inviteRows = [], password = 'Synthetic-test-pass!', forgotIds = [], resetRequests = 0
const uid = '00000000-0000-4000-8000-000000000001'
const boss = '00000000-0000-4000-8000-000000000002'
const inactiveContact = '00000000-0000-4000-8000-000000000003'
const pendingId = '00000000-0000-4000-8000-000000000005'
const facilityId = '00000000-0000-4000-8000-000000000006'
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
    if (url.pathname.endsWith('/staff_invite_permissions')) return json({can_shared:manager,can_reset_supervisors:manager})
    if (url.pathname.endsWith('/manager_pending_supervisors')) return json(pending ? [{profile_id:pendingId,display_id:'S9001',full_name:'Pending Supervisor',created_at:'2026-12-22'}] : [])
    if (url.pathname.endsWith('/manager_activate_supervisor')) { assert.equal((await readBody()).p_profile_id,pendingId); pending=false; return json(null) }
    if (url.pathname.endsWith('/manager_supervisor_facilities')) return json({assigned,facilities:[{id:facilityId,name:'Fixture Site',display_id:'F001'}]})
    if (url.pathname.endsWith('/manager_set_supervisor_facilities')) { assigned=(await readBody()).p_facility_ids; return json(null) }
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
      if (args.p_staff_type === 'supervisor') { assert.equal(args.p_pool_id,null); assert.equal(args.p_expires_hours,24) }
      else assert.equal(args.p_pool_id,inactiveContact)
      inviteRows=[{id:uid,kind:'personal',state:'active',label:args.p_label,uses:0,max_uses:1,expires_at:'2027-01-01',signups:[]}]
      return json({id:uid,token:'abcdefghijklmnopqrstuv',expires_at:'2027-01-01'})
    }
    if (url.pathname.endsWith('/supervisor_cancel_staff_invite')) {
      assert.equal((await readBody()).p_invite_id,uid); inviteRows[0].state='cancelled'; return json(null)
    }
    if (url.pathname.endsWith('/supervisor_create_reset_link')) {
      assert.equal((await readBody()).p_profile_id,uid); resetRequests++
      inviteRows.push({id:'reset-fixture',kind:'reset',state:'active',label:'Fixture Cleaner',target_display_id:'C9000',uses:0,max_uses:1,expires_at:'2027-01-01',signups:[]})
      return json({id:uid,token:'zzzzzzzzzzzzzzzzzzzzzz',expires_at:'2027-01-01',language,display_id:'C9000',full_name:'Fixture Cleaner'})
    }
    if (url.pathname === '/functions/v1/staff-signup') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      if(body.action === 'forgot') { forgotIds.push(body.display_id); return json({ok:true}) }
      if(used) return json({ok:false,error:'invalid_request'},400)
      if(body.action === 'check') return json({ok:true,kind:resetMode?'reset':'personal',language,staff_type:supervisorSignup?'supervisor':replacementSignup?'replacement':'permanent',display_id:'C9000'})
      if(body.action === 'create') { assert.match(body.contact_email,/^[^\s@]+@[^\s@]+\.[^\s@]+$/); assert.equal(body.privacy_ack,true); assert.equal(body.consent,true); assert.equal(body.privacy_version,'2026-12-22'); used=true; password=body.password; return json(supervisorSignup?{display_id:'S9001',pending:true}:{display_id:'C9000',pending:false}) }
      if(body.action === 'reset') { used=true; password=body.password; return json({ok:true}) }
    }
    if(url.pathname === '/auth/v1/token') { authCalls++; const args=await readBody(); if(args.password!==password) return json({message:'Invalid credentials'},400); return json(session) }
    if(url.pathname === '/auth/v1/user') { if(req.method==='PUT') password=(await readBody()).password; return json(owner===supervisor?bossSession.user:session.user) }
    if(url.pathname === '/rest/v1/profiles') { if(url.searchParams.get('role')==='eq.supervisor') return json([supervisor]);
      if(url.searchParams.get('role')?.startsWith('in.')) return json([
        {...profile, is_active:true, contract_type:'contracted'},
        {...profile, id:linkedContact, display_id:'R900', full_name:'Fixture Cover', is_active:true, contract_type:'replacement'},
        {...profile, id:inactiveContact, display_id:'C9001', full_name:'Fixture Inactive', is_active:false, contract_type:'contracted'},
        ...(manager ? [{...supervisor,is_active:true}, ...(pending ? [{...supervisor,id:pendingId,display_id:'S9001',full_name:'Pending Supervisor',is_active:false}] : [])] : [])
      ]);
 const target=url.searchParams.get('id')==='eq.'+uid?profile:owner; return json(req.headers.accept?.includes('object') ? target : [profile]) }
    if(url.pathname.endsWith('/get_my_contact')) return json({setup_complete:true})
    if(url.pathname.endsWith('/get_my_profile_photo')) return json(null)
    if(url.pathname === '/rest/v1/worker_details') return json([{profile_id:uid,photo_path:'fixture/portrait.svg'}])
    if(url.pathname.startsWith('/storage/v1/object/') && url.pathname.endsWith('/fixture/portrait.svg')) {
      res.writeHead(200,{'Content-Type':'image/svg+xml'})
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="#E4EAE3"/><circle cx="48" cy="32" r="19" fill="#B8A77A"/><path d="M12 96a36 36 0 0172 0" fill="#2F4A3D"/></svg>')
    }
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
  await ctx.route('https://flagcdn.com/w80/*.png', route=>route.fulfill({contentType:'image/png',body:Buffer.from(fixtureFlags[route.request().url().split('/').at(-1).slice(0,2)],'base64')}))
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
  inviteRows=[]; pending=true; assigned=[]
  const t=strings[lang], ctx=await context(browser,device,lang,bossSession)
  const page=await ctx.newPage()
  page.setDefaultTimeout(10000)
  const button=key=>page.getByRole('button',{name:t[key],exact:true})
  const disclosure=key=>page.locator('button[aria-controls]').filter({has:page.getByText(t[key],{exact:true})})
  try {
    await page.goto(origin+'/supervisor/workers')
    await page.getByText(t.invite_rtw,{exact:true}).waitFor()
    await page.getByText(t.worker_cover,{exact:true}).waitFor()
    await page.getByText(t.worker_inactive,{exact:true}).waitFor()
    const cleanerRow=page.locator('a[href="/supervisor/workers/'+uid+'"]').last()
    await cleanerRow.locator('img').waitFor()
    assert.equal(await cleanerRow.locator('img').evaluate(image=>image.complete && image.naturalWidth>0),true)
    const coverRow=page.locator('a[href="/supervisor/workers/'+linkedContact+'"]')
    assert.equal(await coverRow.locator('img').count(),0)
    await coverRow.scrollIntoViewIfNeeded()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-worker-rows.png')})
    await page.locator('main').evaluate(element=>element.closest('.fixed')?.scrollTo(0,0))

    assert.equal(await disclosure('invite_list').getAttribute('aria-expanded'),'false')
    assert.equal(await disclosure('invite_reset').getAttribute('aria-expanded'),'false')
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-workers-collapsed.png'),fullPage:true})
    await disclosure('invite_list').click()
    await disclosure('invite_reset').click()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-workers-expanded.png'),fullPage:true})
    await page.getByLabel(t.invite_reset_choose).selectOption(uid)
    await button('invite_create_reset').click()
    await button('invite_copy').click()
    await button('invite_copied').waitFor()
    await disclosure('invite_reset').getByText(t.invite_link_count,{exact:true}).waitFor()
    await disclosure('invite_reset').click()
    await disclosure('invite_reset').click()
    await button('invite_copied').waitFor()
    await disclosure('invite_reset').click()

    await page.getByText(t.invite_pending_supervisors,{exact:true}).waitFor()
    await page.getByRole('button',{name:t.invite_facilities,exact:true}).click()
    await page.getByText('Fixture Site (F001)',{exact:true}).waitFor()
    await page.getByRole('checkbox',{name:'Fixture Site (F001)'}).check()
    await button('invite_facilities_save').click()
    await page.getByText(t.invite_facilities_saved,{exact:true}).waitFor()
    assert.deepEqual(assigned,[facilityId])
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-facilities.png'),fullPage:true})
    await button('invite_activate').click()
    await page.getByText(t.invite_activate_confirm,{exact:true}).waitFor()
    await button('invite_activate').last().click()
    await page.getByText(t.invite_pending_empty,{exact:true}).waitFor()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-needs-site.png'),fullPage:true})
    await button('invite_title').click()
    const staffType=page.locator('[name=staff_type]')
    const kindSelect=page.locator('section').filter({has:page.getByRole('heading',{name:t.invite_title,exact:true})}).locator('select').first()
    await kindSelect.selectOption('shared')
    await staffType.selectOption('supervisor')
    assert.equal(await kindSelect.inputValue(),'personal')
    await page.getByText(t.invite_pending_note,{exact:true}).waitFor()
    assert.equal(await page.locator('[name=pool_id]').count(),0)
    await button('invite_create').click()
    await button('invite_copy').waitFor()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-supervisor-invite.png'),fullPage:true})
    await button('invite_close').click()
    await button('invite_title').click()
    let help=page.locator('details:visible').filter({has:page.getByText(t.invite_how,{exact:true})})
    assert.equal(await help.getAttribute('open'),null)
    await help.locator('summary').click()
    await help.getByText(t.invite_how_for,{exact:true}).waitFor()
    await button('invite_close').click()
    await button('invite_title').click()
    help=page.locator('details:visible').filter({has:page.getByText(t.invite_how,{exact:true})})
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
    await page.getByText('Fixture invitation',{exact:true}).waitFor()
    await button('invite_cancel').click()
    await page.getByText(t.invite_cancelled,{exact:true}).waitFor()
    await page.locator('a[href="/supervisor/workers/'+uid+'"]').filter({hasText:'Fixture Cleaner'}).first().click()
    await page.waitForURL('**/supervisor/workers/'+uid)
    const reset=page.locator('section').filter({has:page.locator('button[aria-controls]').filter({has:page.getByText(t.invite_reset,{exact:true})})})
    await reset.locator('button[aria-controls]').click()
    await reset.getByText(t.invite_how,{exact:true}).click()
    await reset.getByText(t.invite_how_for,{exact:true}).waitFor()
    await page.reload()
    await reset.getByText(t.invite_how_for,{exact:true}).waitFor()
    await reset.getByRole('button',{name:t.invite_create_reset,exact:true}).click()
    await reset.getByRole('button',{name:t.invite_copy,exact:true}).click()
    await reset.getByRole('button',{name:t.invite_copied,exact:true}).waitFor()
    assert.equal(await page.evaluate(()=>window.fixtureClipboard),'https://app.mrbrushandco.co.uk/join/zzzzzzzzzzzzzzzzzzzzzz')
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-reset-link.png'),fullPage:true})
    await page.goto(origin+'/supervisor/workers/'+boss)
    await page.getByRole('checkbox',{name:'Fixture Site (F001)'}).waitFor()
    await page.getByRole('checkbox',{name:'Fixture Site (F001)'}).uncheck()
    await button('invite_facilities_save').click()
    await page.getByText(t.invite_facilities_saved,{exact:true}).waitFor()
    assert.deepEqual(assigned,[])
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

async function round2SupervisorFlow(browser,device,name,lang) {
  const t=strings[lang], ctx=await context(browser,device,lang)
  const page=await ctx.newPage()
  try {
    supervisorSignup=true; used=false
    const previousAuth=authCalls
    await page.goto(origin+'/join/abcdefghijklmnopqrstuv')
    await page.getByRole('heading',{name:t.invite_join}).waitFor()
    assert.equal(await page.locator('[name=english_level], [name=area], input[type=search]').count(),0)
    assert.equal(await page.locator('[name=contact_email]').getAttribute('required'),'')
    await page.locator('[name=full_name]').fill('Fixture Supervisor')
    await page.locator('[name=phone]').fill('07700900123')

    await page.locator('[name=password]').fill('Supervisor-test-pass!')
    await page.locator('[name=confirm]').fill('Supervisor-test-pass!')
    await page.locator('[name=consent]').check()
    await page.locator('[name=privacy_ack]').check()
    await emailChecks(page,t,name+'-'+lang+'-supervisor')
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-supervisor-join.png'),fullPage:true})
    await page.getByRole('button',{name:t.invite_submit,exact:true}).click()
    await page.getByText(t.invite_pending_done,{exact:true}).waitFor()
    assert.equal(authCalls,previousAuth)
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-supervisor-pending.png'),fullPage:true})
  } finally {supervisorSignup=false;await ctx.close()}
  manager=false
  const regular=await context(browser,device,lang,bossSession)
  try {
    const page=await regular.newPage()
    await page.goto(origin+'/supervisor/workers')
    await page.locator('button[aria-controls]').filter({has:page.getByText(t.invite_list,{exact:true})}).click()
    await page.getByRole('button',{name:t.invite_title,exact:true}).click()
    assert.equal(await page.locator('[name=staff_type] option[value=supervisor]').count(),0)
    assert.equal(await page.getByText(t.invite_pending_supervisors,{exact:true}).count(),0)
  } finally {manager=true;await regular.close()}
}


async function emailChecks(page,t,prefix) {
  const submit=page.getByRole('button',{name:t.invite_submit,exact:true})
  const email=page.locator('[name=contact_email]')
  await email.focus()
  await email.blur()
  await page.getByText(t.invite_email_missing,{exact:true}).waitFor()
  assert.equal(await submit.isDisabled(),true)
  await email.fill('invalid')
  await email.blur()
  await page.getByText(t.invite_email_invalid,{exact:true}).waitFor()
  assert.equal(await submit.isDisabled(),true)
  await page.screenshot({path:join(screenshots,prefix+'-email-error.png'),fullPage:true})
  await email.fill('fixture@example.test')
  assert.equal(await submit.isEnabled(),true)
}
async function replacementFlow(browser,device,name,lang) {
  const ctx=await context(browser,device,lang)
  replacementSignup=true;used=false
  try {
    const page=await ctx.newPage()
    await page.goto(origin+'/join/abcdefghijklmnopqrstuv')
    await page.locator('[name=full_name]').fill('Fixture Cover')
    await page.locator('[name=phone]').fill('07700900123')
    await page.locator('[name=area]').fill('London')
    await page.locator('[name=password]').fill('Synthetic-test-pass!')
    await page.locator('[name=confirm]').fill('Synthetic-test-pass!')
    await page.locator('[name=consent]').check()
    await page.locator('[name=privacy_ack]').check()
    await emailChecks(page,strings[lang],name+'-'+lang+'-cover')
  } finally {replacementSignup=false;await ctx.close()}
}
async function desktopWorkers(browser,name,lang) {
  const ctx=await context(browser,{viewport:{width:1440,height:900}},lang,bossSession)
  try {
    const page=await ctx.newPage()
    const t=strings[lang]
    await page.goto(origin+'/supervisor/workers')
    const invite=page.locator('button[aria-controls]').filter({has:page.getByText(t.invite_list,{exact:true})})
    const reset=page.locator('button[aria-controls]').filter({has:page.getByText(t.invite_reset,{exact:true})})
    await page.getByText(t.worker_cover,{exact:true}).waitFor()
    assert.equal(await invite.getAttribute('aria-expanded'),'false')
    assert.equal(await reset.getAttribute('aria-expanded'),'false')
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-desktop-collapsed.png'),fullPage:true})
    await invite.click();await reset.click()
    await page.screenshot({path:join(screenshots,name+'-'+lang+'-desktop-expanded.png'),fullPage:true})
    await page.reload()
    assert.equal(await invite.getAttribute('aria-expanded'),'true')
    assert.equal(await reset.getAttribute('aria-expanded'),'true')
  } finally {await ctx.close()}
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
        await ctx.route('https://flagcdn.com/w80/*.png', route=>route.fulfill({contentType:'image/png',body:Buffer.from(fixtureFlags[route.request().url().split('/').at(-1).slice(0,2)],'base64')}))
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
        const submit=page.getByRole('button',{name:strings[language].invite_submit,exact:true})
        assert.equal(await submit.isDisabled(),true)
        const privacy=page.getByRole('button',{name:strings[language].invite_privacy,exact:true})
        await privacy.click()
        await page.getByRole('dialog').waitFor()
        await page.getByRole('dialog').getByText('a contact email.',{exact:false}).waitFor()
        await page.screenshot({path:join(screenshots,name+'-'+language+'-privacy.png'),fullPage:true})
        await page.getByRole('dialog').getByRole('button',{name:strings[language].invite_close,exact:true}).click()
        assert.equal(await page.locator('[name=full_name]').inputValue(),'Fixture Cleaner')
        assert.equal(await privacy.evaluate(element=>document.activeElement===element),true)
        await privacy.click()
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({state:'hidden'})
        assert.equal(await page.locator('[name=password]').inputValue(),'Synthetic-test-pass!')
        assert.equal(await privacy.evaluate(element=>document.activeElement===element),true)
        await page.getByRole('searchbox').fill('Wimbledon')
        await page.getByRole('button',{name:'South Wimbledon',exact:true}).click()
        await page.getByRole('button',{name:strings[language].invite_clear,exact:true}).click()
        await page.getByRole('searchbox').fill('Wimbledon')
        await page.getByRole('button',{name:'South Wimbledon',exact:true}).click()
        await page.locator('[name=consent]').check()
        assert.equal(await submit.isDisabled(),true)
        await page.locator('[name=privacy_ack]').check()
        assert.equal(await submit.isDisabled(),true)
        assert.equal(await page.locator('button[aria-pressed] img').count(),3)
        await page.waitForFunction(()=>[...document.querySelectorAll('button[aria-pressed] img')].every(image=>image.naturalWidth>0))
        await page.getByText(strings[language].invite_mismatch,{exact:true}).waitFor()
        assert.equal(used,false)
        await page.locator('[name=confirm]').fill('Synthetic-test-pass!')
        await emailChecks(page,strings[language],name+'-'+language+'-permanent')
        await submit.click()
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
        await round2SupervisorFlow(browser,device,name,language)
        await replacementFlow(browser,device,name,language)
        await desktopWorkers(browser,name,language)
        console.log(name,language,'passed')
      }
    } finally { await browser.close() }
  }
} finally {server.close()}
console.log(screenshots)
