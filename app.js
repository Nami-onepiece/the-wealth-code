const SUPABASE_URL="https://evjikpdkugmbvjoppxxc.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_IUfgdVXHxMjJLgx5XoAnqA_wMT8RkMM";

let supabaseClient=null;
async function ensureSupabase(){
  if(!window.supabase?.createClient)throw new Error('Supabase client is unavailable. Refresh and try again.');
  return supabaseClient ||= window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
}
const $=id=>document.getElementById(id),money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(Number(n)||0);
const num=id=>Number($(id)?.value),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const emptyState=()=>({budget:{},debts:[],savings:{},credit:{},medical:{},medicalBills:[]});
const normalize=data=>{
  const result={...emptyState(),...(data&&typeof data==='object'&&!Array.isArray(data)?data:{})};
  for(const k of ['budget','savings','credit','medical'])if(!result[k]||typeof result[k]!=='object'||Array.isArray(result[k]))result[k]={};
  for(const k of ['debts','medicalBills'])if(!Array.isArray(result[k]))result[k]=[];
  return result;
};
let state=emptyState(),currentUser=null,cloudReady=false,activeCloudUserId=null,cloudRealtimeChannel=null;
let sync;
const draftGroups={
  budget:['income','housing','utilities','food','transport','payments','insurance','other'],
  savings:['sExpenses','sCurrent','sMonths','sContribution'],
  medical:['medProvider','medAmount','medInsurance','medDue']
};
const drafts=new Set();
for(const [group,ids] of Object.entries(draftGroups))for(const id of ids){
  $(id).addEventListener('input',()=>drafts.add(group));
  $(id).addEventListener('change',()=>drafts.add(group));
}
function setWorkspaceReady(ready){
  document.querySelectorAll('.page').forEach(p=>p.inert=!ready);
}
function renderIncoming(){
  const values={};
  for(const group of drafts)for(const id of draftGroups[group])values[id]=$(id).value;
  renderAllState();
  for(const [id,value] of Object.entries(values))$(id).value=value;
}
function setAuthMessage(m,bad=false){$('authMessage').textContent=m;$('authMessage').style.color=bad?'#ff9999':'#9aa8ba'}
function updateRecovery(){
  if(!sync)return;
  const select=$('recoverySelect'), entries=sync.backups(currentUser?.id);
  select.replaceChildren(new Option('Choose a local copy',''));
  if(currentUser&&sync.guest())select.add(new Option('Guest data on this device','guest'));
  entries.forEach(e=>select.add(new Option(e.time+' · '+e.reason,e.key)));
}
function persist(){
  try{
    if(currentUser&&!cloudReady){setAuthMessage('Cloud data is still loading. Please wait before saving.',true);return}
    const result=sync.save(state);
    if(result?.catch)result.catch(e=>setAuthMessage(e.message,true));
    refreshDashboard();refreshCoachContext();updateRecovery();
  }catch(e){setAuthMessage('Local storage could not be saved: '+e.message,true)}
}
function installSync(client){
  if(sync)return;
  sync=new WealthSync.Sync({storage:localStorage,remote:WealthSync.transport(client),
    onData:data=>{state=normalize(data);cloudReady=true;setWorkspaceReady(true);renderIncoming();updateRecovery()},
    onStatus:message=>{
      $('syncStatus').textContent=message;
      $('conflictActions').classList.toggle('hidden',!sync.conflict);
      updateRecovery();
    }});
}
function renderBudget(){let b=state.budget||{};['income','housing','utilities','food','transport','payments','insurance','other'].forEach(k=>$(k).value='');['income','housing','utilities','food','transport','payments','insurance','other'].forEach(k=>{if(k in b)$(k).value=b[k]});let inc=+b.income||0,ex=['housing','utilities','food','transport','payments','insurance','other'].reduce((s,k)=>s+(+b[k]||0),0),left=inc-ex;$('bExpense').textContent=money(ex);$('bLeft').textContent=money(left);$('bLeft').className='metric '+(left>=0?'green':'red');$('bProgress').style.width=(inc?Math.min(100,ex/inc*100):0)+'%';$('weekly').textContent=money(Math.max(0,left)/4.33);$('bAdvice').textContent=!inc?'Enter income and expenses.':left<0?'Expenses exceed income. Review flexible spending.':left===0?'No remaining cushion.':'Assign the remaining amount to savings, debt, and upcoming expenses.'}
function budgetValues(){let b=state.budget||{},income=+b.income||0,expenses=['housing','utilities','food','transport','payments','insurance','other'].reduce((s,k)=>s+(+b[k]||0),0);return{income,expenses}}
function refreshDashboard(){let {income,expenses}=budgetValues(),left=income-expenses,s=state.savings||{},debts=state.debts||[],debt=debts.reduce((a,d)=>a+(+d.balance||0),0);$('mIncome').textContent=money(income);$('mExpense').textContent=money(expenses);$('mLeft').textContent=money(left);$('mFund').textContent=money(s.current||0);$('mFundSub').textContent=s.target?Math.round((s.current||0)/s.target*100)+'% of target':'Set your savings balance';let vals=[['Cash flow',income?Math.max(0,Math.min(100,left/income*100)):0],['Emergency savings',s.target?Math.min(100,(s.current||0)/s.target*100):0],['Debt position',debt?Math.max(10,75-Math.min(65,debt/Math.max(income,1)*30)):75],['Planning activity',state.budget?.income?70:10]],score=Math.round(vals.reduce((a,v)=>a+v[1],0)/4);$('score').textContent=score+' / 100';$('scoreBars').innerHTML=vals.map(v=>`<div class="barrow"><span>${v[0]}</span><div class="track"><div class="fill" style="width:${v[1]}%"></div></div><b>${Math.round(v[1])}</b></div>`).join('');let steps=[];if(!income)steps.push(['Set up your budget','Enter monthly income and expenses.']);if(!debts.length)steps.push(['Add your debts','Enter balances and APRs.']);if(!s.target)steps.push(['Set an emergency fund goal','Start with one month of essential expenses.']);if(!steps.length)steps.push(['Give every dollar a job','Plan debt, savings, and long-term goals.']);$('nextSteps').innerHTML=steps.slice(0,3).map((x,i)=>`<div class="listitem"><div><strong>${x[0]}</strong><small>${x[1]}</small></div><span class="gold">0${i+1}</span></div>`).join('')}
function refreshCoachContext(){let {income,expenses}=budgetValues(),debt=(state.debts||[]).reduce((a,d)=>a+(Number(d.balance)||0),0),s=state.savings||{};$('coachContext').innerHTML=`<div class="listitem"><div><strong>Monthly cash flow</strong><small>${income?money(income-expenses)+' left':'Budget not set up'}</small></div></div><div class="listitem"><div><strong>Total entered debt</strong><small>${money(debt)}</small></div></div><div class="listitem"><div><strong>Emergency savings</strong><small>${s.target?money(s.current)+' of '+money(s.target):'No target entered'}</small></div></div>`}
function renderDebts(){$('debtList').innerHTML=(state.debts||[]).length?state.debts.map(d=>`<div class="listitem"><div><strong>${esc(d.name)}</strong><small>${money(d.balance)} · ${esc(d.apr)}% APR · min ${money(d.min)}</small></div><button class="danger" data-remove-debt="${esc(d.id)}">Remove</button></div>`).join(''):'<div class="small">No debts added yet.</div>'}
function renderMedicalBills(){let bills=state.medicalBills||[];$('medicalBillCount').textContent=bills.length+' SAVED';$('medicalBillsList').innerHTML=bills.length?bills.slice().sort((a,b)=>b.updatedAt-a.updatedAt).map(b=>`<div class="listitem"><div><strong>${esc(b.provider)}</strong><small>${money(b.amount)} · ${esc(b.insurance)}${b.due?' · Due '+esc(formatMedicalDateUS(b.due)):''}</small><small>Saved ${new Date(b.updatedAt).toLocaleDateString('en-US')}</small></div><div class="actions" style="margin:0"><button class="secondary" data-open-bill="${esc(b.id)}">Open</button><button class="danger" data-delete-bill="${esc(b.id)}">Delete</button></div></div>`).join(''):'<div class="small">No saved bills yet. Create a checklist to save your first bill.</div>'}
function renderAllState(){renderBudget();renderDebts();renderCreditDisplay();refreshDashboard();refreshCoachContext();let s=state.savings||{};['sExpenses','sCurrent','sContribution'].forEach(k=>$(k).value='');$('sMonths').value='3';renderSavingsResult();if(s.expenses){$('sExpenses').value=s.expenses;$('sCurrent').value=s.current||0;$('sMonths').value=s.months||3;$('sContribution').value=s.contribution||0;renderSavingsResult()}let m=state.medical||{};$('medProvider').value=m.provider||'';$('medAmount').value=m.amount??'';$('medInsurance').value=m.insurance||'Insurance processed';setMedicalDue(m.due||'');renderMedicalBills();if(m.provider||m.amount||m.due)renderMedicalChecklist(m,false);else $('medResult').textContent='Add bill details to create a review checklist.'}
function renderCreditDisplay(){let checks=[...document.querySelectorAll('[data-credit]')],c=state.credit||{};checks.forEach(x=>x.checked=!!c[x.dataset.credit]);let n=checks.filter(x=>x.checked).length;$('creditCount').textContent=n+' / 5';$('creditProgress').style.width=n*20+'%'}
function saveBudget(){let keys=['income','housing','utilities','food','transport','payments','insurance','other'];if(keys.some(k=>!Number.isFinite(num(k))||num(k)<0)){$('authMessage').textContent='Budget amounts must be nonnegative.';return}state.budget={};keys.forEach(k=>state.budget[k]=num(k));drafts.delete('budget');persist();renderBudget();alert('Budget saved.')}
function resetBudget(){['income','housing','utilities','food','transport','payments','insurance','other'].forEach(k=>$(k).value='');state.budget={};drafts.delete('budget');persist();renderBudget()}
function addDebt(){let name=$('dName').value.trim(),balance=num('dBalance'),apr=num('dApr'),min=num('dMin');if(!name||!Number.isFinite(balance)||balance<=0||!Number.isFinite(apr)||apr<0||!Number.isFinite(min)||min<=0){alert('Enter a debt name, a balance greater than zero, an APR of 0% or more, and a minimum payment greater than zero.');return}state.debts.push({id:Date.now(),name,balance,apr,min});['dName','dBalance','dApr','dMin'].forEach(k=>$(k).value='');persist();renderDebts()}
function removeDebt(id){state.debts=state.debts.filter(d=>String(d.id)!==String(id));persist();renderDebts()}
function clearDebts(){if(confirm('Remove all debts?')){state.debts=[];persist();renderDebts()}}
function calculateDebt(){let ds=(state.debts||[]).map(d=>({...d,balance:Number(d.balance),apr:Number(d.apr),min:Number(d.min)})),budget=num('dBudget'),strategy=$('dStrategy').value;if(!ds.length||!Number.isFinite(budget)||budget<=0){$('debtResult').textContent='Add at least one debt and a monthly budget greater than zero.';return}if(ds.some(d=>!Number.isFinite(d.balance)||d.balance<=0||!Number.isFinite(d.apr)||d.apr<0||!Number.isFinite(d.min)||d.min<=0)){$('debtResult').textContent='One or more saved debts have invalid values. Review each balance, APR, and minimum payment.';return}let mins=ds.reduce((s,d)=>s+d.min,0);if(budget<mins){$('debtResult').innerHTML='<strong class="red">Payment budget is below the combined minimum payments.</strong>';return}let months=0,interest=0;while(ds.some(d=>d.balance>.01)&&months<1200){months++;ds.forEach(d=>{let i=d.balance*d.apr/1200;d.balance+=i;interest+=i});let order=ds.filter(d=>d.balance>.01).sort((a,b)=>strategy==='avalanche'?b.apr-a.apr:a.balance-b.balance),left=budget;for(let d of order){let p=Math.min(d.balance,d.min,left);d.balance-=p;left-=p}for(let d of order){if(left<=0)break;let p=Math.min(d.balance,left);d.balance-=p;left-=p}}let done=ds.every(d=>d.balance<=.01);$('debtResult').innerHTML=`<div class="metric-label">ESTIMATED PAYOFF TIME</div><strong>${done?months+' months':'Not paid off within 100 years'}</strong><p class="small">Estimated interest: ${money(interest)} · ${strategy==='avalanche'?'Avalanche':'Snowball'}</p>`}
function calcSavings(){let e=num('sExpenses'),c=num('sCurrent'),m=num('sMonths'),con=num('sContribution');if(!Number.isFinite(e)||e<=0){$('sResult').textContent='Enter essential monthly expenses greater than zero.';return}if(!Number.isFinite(c)||c<0||!Number.isFinite(con)||con<0||![1,3,6].includes(m)){$('sResult').textContent='Enter savings and monthly contributions of zero or more, and choose a valid target period.';return}let target=e*m;state.savings={expenses:e,current:c,months:m,contribution:con,target};drafts.delete('savings');persist();renderSavingsResult()}
function renderSavingsResult(){let s=state.savings||{},target=+s.target||0;if(!target){$('sResult').textContent='Enter your numbers to see your target.';return}let gap=Math.max(0,target-(+s.current||0)),con=+s.contribution||0;$('sResult').innerHTML=`<div class="metric-label">YOUR ${esc(s.months||3)}-MONTH TARGET</div><div class="metric gold">${money(target)}</div><div class="small">Current: ${money(s.current)} · Remaining: ${money(gap)}</div><div class="progress"><div style="width:${Math.min(100,(s.current||0)/target*100)}%"></div></div><strong>${gap===0?'Goal reached':con?Math.ceil(gap/con)+' months':'Add a monthly contribution'}</strong>`}
function calcInvest(){let p=num('iStart'),c=num('iMonthly'),r=Number($('iReturn').value)/100,y=num('iYears');if(!Number.isFinite(p)||p<0||!Number.isFinite(c)||c<0){$('iResult').textContent='Starting amount and monthly contribution must be zero or more.';return}if(!Number.isFinite(r)||r<=-1){$('iResult').textContent='Enter a valid annual return greater than -100%.';return}if(!Number.isInteger(y)||y<1||y>70){$('iResult').textContent='Enter a time horizon from 1 to 70 years.';return}let rate=Math.pow(1+r,1/12)-1,n=y*12,fv=p*Math.pow(1+rate,n)+(rate?c*(Math.pow(1+rate,n)-1)/rate:c*n),con=p+c*n;$('iResult').innerHTML=`<div class="metric-label">HYPOTHETICAL FUTURE VALUE</div><strong>${money(fv)}</strong><p class="small">Contributions ${money(con)} · Illustrative growth ${money(fv-con)}. Assumes monthly contributions at month-end, monthly compounding at an equivalent rate, and excludes taxes, fees, and inflation. Returns are not guaranteed.</p>`}
function updateCredit(){let checks=[...document.querySelectorAll('[data-credit]')];state.credit=Object.fromEntries(checks.map(x=>[x.dataset.credit,x.checked]));let n=checks.filter(x=>x.checked).length;$('creditCount').textContent=n+' / 5';$('creditProgress').style.width=n*20+'%';persist()}
document.querySelectorAll('[data-credit]').forEach(x=>x.addEventListener('change',updateCredit));
function calcCredit(){let b=num('cBalance'),l=num('cLimit');if(!Number.isFinite(b)||b<0){$('cResult').textContent='Enter a total card balance of zero or more.';return}if(!Number.isFinite(l)||l<=0){$('cResult').textContent='Enter a total credit limit greater than zero.';return}let p=b/l*100;$('cResult').innerHTML=`<div class="metric-label">CREDIT UTILIZATION</div><strong>${p.toFixed(1)}%</strong><p class="small">${p<=10?'Relatively low utilization.':p<=30?'Consider reducing balances if practical.':p<=100?'Utilization is high; reducing revolving balances may help.':'Balances exceed the entered total credit limit. Check the figures; utilization is above 100%.'}</p>`}
function setMedicalDue(value){$('medDue').value=value||''}
function formatMedicalDateUS(v){if(!v)return '';let m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v);return m?`${m[2]}/${m[3]}/${m[1]}`:v}
function buildMedicalTasks(m){let tasks=['Request an itemized bill and check each charge.','Compare the bill with your Explanation of Benefits (EOB), if insured.','Ask whether the claim was processed and coded correctly.','Ask about financial assistance, charity care, and eligibility.','Request written terms for any payment plan before agreeing.'];if(m.insurance==='Not submitted to insurance')tasks.unshift('Contact your insurer and provider to ask about submitting the claim.');if(m.insurance==='Uninsured / self-pay')tasks.unshift('Ask whether an uninsured/self-pay discount or financial assistance is available.');return tasks}
function renderMedicalChecklist(m,showSaved=true){let tasks=buildMedicalTasks(m);$('medResult').innerHTML=`<div class="metric-label">REVIEW PLAN · ${esc(m.provider||'your provider')}</div><strong>${money(m.amount)}</strong><p class="small">Insurance status: ${esc(m.insurance||'Not sure')} ${m.due?'· Due: '+esc(formatMedicalDateUS(m.due)):''}</p><div class="list">${tasks.map(t=>`<div class="listitem"><span class="small">□ ${esc(t)}</span></div>`).join('')}</div>${showSaved?'<p class="small green">Bill saved successfully.</p>':''}`}
function makeMedical(){let provider=$('medProvider').value.trim(),amount=num('medAmount'),insurance=$('medInsurance').value,due=$('medDue').value;if(!provider){alert('Enter the provider or hospital name first.');$('medProvider').focus();return}if(!Number.isFinite(amount)||amount<=0){alert('Enter a bill amount greater than zero.');$('medAmount').focus();return}let id='bill_'+Date.now(),bill={id,provider,amount,insurance,due,updatedAt:Date.now()};state.medical={provider,amount,insurance,due};state.medicalBills=state.medicalBills||[];state.medicalBills.push(bill);drafts.delete('medical');persist();renderMedicalChecklist(bill,true);renderMedicalBills()}
function openMedicalBill(id){let b=(state.medicalBills||[]).find(x=>x.id===id);if(!b)return;$('medProvider').value=b.provider;$('medAmount').value=b.amount;$('medInsurance').value=b.insurance;setMedicalDue(b.due||'');renderMedicalChecklist(b,false);window.scrollTo({top:0,behavior:'smooth'})}
function deleteMedicalBill(id){if(!confirm('Delete this saved medical bill?'))return;state.medicalBills=(state.medicalBills||[]).filter(b=>b.id!==id);persist();renderMedicalBills()}
function clearMedicalForm(){['medProvider','medAmount'].forEach(k=>$(k).value='');setMedicalDue('');$('medInsurance').value='Insurance processed';$('medResult').textContent='Add bill details to create a review checklist.'}
function coachReply(q){let {income,expenses}=budgetValues(),left=income-expenses,debts=state.debts||[],total=debts.reduce((a,d)=>a+(Number(d.balance)||0),0),s=state.savings||{},t=q.toLowerCase();if(/budget|cash flow|left|spend|income/.test(t))return income?`Your budget shows ${money(income)} income and ${money(expenses)} expenses, leaving ${money(left)} monthly.`:'Enter your income and expenses in Money Survival first.';if(/debt|credit card|pay off/.test(t))return debts.length?`You entered ${debts.length} debt(s), totaling ${money(total)}. Avalanche targets the highest APR first; Snowball targets the smallest balance first. Keep minimums current.`:'Add balances, APRs, and minimum payments in Debt Destroyer.';if(/emergency|saving|save/.test(t))return s.target?`Your target is ${money(s.target)}; current savings are ${money(s.current)}; remaining gap is ${money(Math.max(0,s.target-s.current))}.`:'A common long-term target is 3–6 months of essential expenses, depending on circumstances.';if(/medical|hospital|bill/.test(t))return'Ask for an itemized bill, compare it with your insurer’s EOB, and ask about financial assistance and written payment-plan terms.';return'I can help with budgeting, debt, emergency savings, investing concepts, credit habits, and medical bills.'}
function askCoach(){let q=$('coachInput').value.trim();if(!q)return;$('chat').insertAdjacentHTML('beforeend',`<div class="bubble user">${esc(q)}</div><div class="bubble bot">${esc(coachReply(q))}</div>`);$('coachInput').value=''}
function quickAsk(q){$('coachInput').value=q;askCoach()}
const titles={dashboard:'Financial Overview',budget:'Money Survival',debt:'Debt Destroyer',savings:'Emergency Fund Builder',invest:'Investment Roadmap',credit:'Credit Score Coach',medical:'Medical Bill Helper',coach:'Wealth AI Coach'};
document.querySelectorAll('#nav button').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('#nav button').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===b.dataset.page));$('pageTitle').textContent=titles[b.dataset.page]}));
function renderAuth(user){let yes=!!user;$('authForms').classList.toggle('hidden',yes);$('signedInArea').classList.toggle('hidden',!yes);$('authState').textContent=yes?'SIGNED IN':'GUEST MODE';$('authStatus').textContent=yes?(user.email||'Signed in'):'Not signed in';$('signedInEmail').textContent=yes?'Signed in as '+(user.email||'your account'):''}

function stopRealtime(){
  if(cloudRealtimeChannel&&supabaseClient){void supabaseClient.removeChannel(cloudRealtimeChannel);cloudRealtimeChannel=null}
}
function startCloudRealtime(id){
  stopRealtime();
  cloudRealtimeChannel=supabaseClient.channel('wealthcode-financial-sync-'+id)
    .on('postgres_changes',{event:'*',schema:'public',table:'user_financial_data',filter:'user_id=eq.'+id},payload=>{
      if(currentUser?.id===id&&payload.eventType!=='DELETE')void sync.refresh();
    }).subscribe(status=>{
      if(currentUser?.id===id&&['CHANNEL_ERROR','TIMED_OUT'].includes(status))
        $('syncStatus').textContent='Realtime disconnected · Retry cloud sync to reconnect';
    });
}
async function loadCloudState(user,force=false){
  if(!user?.id||(!force&&activeCloudUserId===user.id))return;
  activeCloudUserId=user.id;currentUser=user;cloudReady=false;stopRealtime();
  drafts.clear();setWorkspaceReady(false);
  try{
    const guest=normalize(sync.guest());
    await sync.open(user.id,guest);
    if(currentUser?.id===user.id)startCloudRealtime(user.id);
  }catch(e){
    if(currentUser?.id!==user.id)return;
    activeCloudUserId=null;
    setAuthMessage('Signed in, but cloud data could not load: '+e.message,true);
  }
}
function handleSignedOut(){
  stopRealtime();sync.close();currentUser=null;cloudReady=false;activeCloudUserId=null;
  drafts.clear();setWorkspaceReady(true);
  state=normalize(sync.guest());renderAllState();updateRecovery();
  $('chat').innerHTML='<div class="bubble bot">Hi. Ask me about your financial plan.</div>';
  $('coachInput').value='';
}
async function signUp(){
  const email=$('authEmail').value.trim(),password=$('authPassword').value;
  if(!$('authEmail').checkValidity()||!email||password.length<8){setAuthMessage('Enter a valid email and a password with at least 8 characters.',true);return}
  try{
    const c=await ensureSupabase();setAuthMessage('Creating your account…');
    const {data,error}=await c.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}});
    if(error)throw error;
    if(data.session){renderAuth(data.user);await loadCloudState(data.user)}
    else setAuthMessage('Check your email for a confirmation link, then sign in.');
  }catch(e){setAuthMessage(e.message,true)}
}
async function signIn(){
  const email=$('authEmail').value.trim(),password=$('authPassword').value;
  if(!$('authEmail').checkValidity()||!email||!password){setAuthMessage('Enter a valid email and password.',true);return}
  try{
    const c=await ensureSupabase();setAuthMessage('Signing in…');
    const {data,error}=await c.auth.signInWithPassword({email,password});
    if(error)throw error;renderAuth(data.user);await loadCloudState(data.user);
  }catch(e){setAuthMessage(e.message,true)}
}
async function signInGoogle(){
  try{
    const c=await ensureSupabase(),{error}=await c.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});
    if(error)throw error;
  }catch(e){setAuthMessage(e.message,true)}
}
async function retryCloudSync(){
  if(!currentUser)return;
  try{
    if(!cloudReady){await loadCloudState(currentUser,true);return}
    if(sync.conflict){setAuthMessage('Choose a version before retrying.',true);return}
    await sync.flush();await sync.refresh();startCloudRealtime(currentUser.id);
    setAuthMessage(sync.dirty?'Changes remain saved locally. Check the cloud status.':'Cloud sync is up to date.',sync.dirty);
  }catch(e){setAuthMessage(e.message,true)}
}
async function signOut(){
  try{
    if(cloudReady){await sync.flush();if(sync.dirty||sync.conflict)throw new Error('Local changes are waiting for cloud sync. Resolve the conflict or retry first.')}
    const c=await ensureSupabase(),{error}=await c.auth.signOut({scope:'local'});
    if(error)throw error;
    handleSignedOut();renderAuth(null);setAuthMessage('Signed out. Your account data remains in the cloud.');
  }catch(e){setAuthMessage('Could not sign out: '+e.message,true)}
}
async function resolveConflict(choice){
  try{await sync.resolve(choice);updateRecovery()}catch(e){setAuthMessage(e.message,true)}
}
function recoverLocal(){
  const selection=$('recoverySelect').value;
  const data=selection==='guest'?sync.guest():sync.get(selection)?.data;
  if(!data||!confirm('Replace the current view with this local copy? The current version will be backed up.'))return;
  state=normalize(data);persist();renderAllState();
}
$('signUpBtn').addEventListener('click',signUp);
$('signInBtn').addEventListener('click',signIn);
$('googleBtn').addEventListener('click',signInGoogle);
$('retrySyncBtn').addEventListener('click',retryCloudSync);
$('signOutBtn').addEventListener('click',signOut);
$('keepCloudBtn').addEventListener('click',()=>resolveConflict('cloud'));
$('keepLocalBtn').addEventListener('click',()=>resolveConflict('local'));
$('recoverBtn').addEventListener('click',recoverLocal);
async function init(){
  try{
    const c=await ensureSupabase();installSync(c);
    state=normalize(sync.guest());renderAllState();updateRecovery();
    c.auth.onAuthStateChange((event,session)=>{
      // Defer SDK calls outside the auth callback's lock.
      setTimeout(()=>{
        if(session?.user){renderAuth(session.user);void loadCloudState(session.user)}
        else if(event==='SIGNED_OUT'){handleSignedOut();renderAuth(null)}
      },0);
    });
    const {data,error}=await c.auth.getSession();
    if(error)throw error;
    if(data.session?.user){renderAuth(data.session.user);await loadCloudState(data.session.user)}
    else renderAuth(null);
  }catch(e){setAuthMessage('Login service unavailable: '+e.message,true)}
}
document.addEventListener('click',event=>{
  const b=event.target.closest('[data-remove-debt],[data-open-bill],[data-delete-bill]');
  if(!b)return;
  if(b.hasAttribute('data-remove-debt')){if(confirm('Remove this debt?'))removeDebt(b.dataset.removeDebt)}
  if(b.hasAttribute('data-open-bill'))openMedicalBill(b.dataset.openBill);
  if(b.hasAttribute('data-delete-bill'))deleteMedicalBill(b.dataset.deleteBill);
});
void init();

