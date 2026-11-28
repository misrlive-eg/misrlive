(function(){
document.addEventListener('click',function(e){var c=e.target.closest&&e.target.closest('[data-confirm]');if(c&&c.tagName!=='FORM'&&!confirm(c.dataset.confirm))e.preventDefault()});
document.addEventListener('submit',function(e){var c=e.target.dataset&&e.target.dataset.confirm;if(c&&!confirm(c))e.preventDefault()});
var ed=document.getElementById('ed'),f=document.getElementById('ef');if(!ed)return;
var csrf=f.querySelector('[name=_csrf]').value;
document.execCommand('defaultParagraphSeparator',false,'p');
if(!ed.innerHTML.trim())ed.innerHTML='<p><br></p>';
document.querySelectorAll('.tbx button').forEach(function(b){b.addEventListener('click',function(){
 var c=b.dataset.c;ed.focus();
 if(c==='link'){var u=prompt('الرابط (https://...)');if(u&&/^(https?:|\/|mailto:)/.test(u))document.execCommand('createLink',false,u);}
 else if(c==='img'){var i=document.createElement('input');i.type='file';i.accept='image/*';i.onchange=function(){up(i.files[0],function(u){ed.focus();document.execCommand('insertHTML',false,'<p><img src="'+u+'" alt=""></p>')})};i.click();}
 else if(c.indexOf(':')>0){var p=c.split(':');document.execCommand(p[0],false,p[1]);}
 else document.execCommand(c,false,null);
})});
function up(file,cb){if(!file)return;var s=document.getElementById('us');s.textContent='جار الرفع...';
 fetch('/admin/upload',{method:'POST',headers:{'x-csrf':csrf},body:file}).then(function(r){return r.json()}).then(function(j){if(j.url){s.textContent='تم الرفع';cb(j.url)}else s.textContent=j.error||'فشل الرفع'}).catch(function(){s.textContent='فشل الرفع'});}
document.getElementById('fi').addEventListener('change',function(e){up(e.target.files[0],function(u){document.getElementById('im').value=u;var p=document.getElementById('pv');p.src=u;p.hidden=false})});
ed.addEventListener('paste',function(e){e.preventDefault();var t=(e.clipboardData||window.clipboardData).getData('text/plain');
 document.execCommand('insertHTML',false,t.split(/\n{1,}/).filter(Boolean).map(function(x){return '<p>'+x.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</p>'}).join(''));});
f.addEventListener('submit',function(){document.getElementById('bd').value=ed.innerHTML});
var t=document.getElementById('t'),tc=document.getElementById('tc');function c(){tc.textContent=t.value.length+' حرف (المثالي 50-70)'}t.addEventListener('input',c);c();
})();
