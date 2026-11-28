(function(){var b=document.getElementById('burger'),n=document.getElementById('nav');
b&&b.addEventListener('click',function(){var o=n.classList.toggle('open');b.setAttribute('aria-expanded',o)});
var c=document.getElementById('cookie');try{if(!localStorage.getItem('ml_ck')){c.hidden=false}}catch(e){}
document.getElementById('cookie-ok').addEventListener('click',function(){c.hidden=true;try{localStorage.setItem('ml_ck','1')}catch(e){}});})();
