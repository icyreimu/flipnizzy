const P=require('../runtime/pricing.js');
const sale=(price,postage=null)=>({price,postage});
const settings=[
 {ebayCount:5,ebayStat:'median',ebayIncludePostage:false,ebayFeePct:0,ebayPostageCost:0},
 {ebayCount:3,ebayStat:'mean',ebayIncludePostage:true,ebayFeePct:12.8,ebayPostageCost:1.5},
 {ebayCount:10,ebayStat:'median',ebayIncludePostage:true,ebayFeePct:5,ebayPostageCost:0.75},
 {ebayCount:2,ebayStat:'median',ebayIncludePostage:false,ebayFeePct:0,ebayPostageCost:0,sourceOrder:'vinted,ebay,cex',useEbay:true,useCex:false,useVinted:true},
 {ebayCount:5,ebayStat:'median',ebayIncludePostage:false,ebayFeePct:0,ebayPostageCost:0,sourceOrder:'cex,vinted,ebay',useEbay:false,useCex:true,useVinted:true},
];
const asking=(...prices)=>prices.map(price=>({price}));
// How the "Price sources" setting is read: the order (tidied up) and which are on.
const sourceSettings=[
 {},
 {sourceOrder:'cex,ebay,vinted',useVinted:true},
 {sourceOrder:' vinted , nonsense,vinted',useEbay:false,useCex:true,useVinted:true},
 {sourceOrder:'',useEbay:true,useCex:false,useVinted:false},
 {sourceOrder:'cex',useEbay:false,useCex:false,useVinted:false},
];
const bundles=[
 [{cex:{cash:18,voucher:24},sales:[sale(32,2.99),sale(20),sale(24.99,0),sale(46.95,3.1),sale(30.34),sale(22.95,1)]},
  {cex:{cash:3,voucher:5},sales:null,vinted:asking(8,5,6.5,20)},
  {cex:null,sales:[sale(9.99,2.5),sale(12)]}],
 [{cex:{cash:12,voucher:16},sales:[sale(25),sale(24),sale(26.14),sale(25,2),sale(26.7)],vinted:asking(22,18,30)}],
 [{cex:null,sales:[],vinted:[]},{cex:null,sales:null}],
 [],
];
const costs=[null,0,10,25,40,1000];
const cases=[];
for(const [si,s] of settings.entries())for(const [bi,b] of bundles.entries()){
 const t=P.totals(b,s);
 const stats=b.map(g=>g.sales?P.ebayStats(g.sales,s):null).map(x=>x&&{used:x.sales.length,median:x.median,mean:x.mean,value:x.value});
 const vinted=b.map(g=>g.vinted?P.vintedStats(g.vinted,s):null).map(x=>x&&{shown:x.listings.map(l=>l.price),count:x.count,low:x.low,value:x.value});
 const verdicts=[];
 for(const c of costs)for(const target of [0,5,12.5]){const v=P.verdict(t,c,target);verdicts.push({cost:c,target,route:v.route,value:v.value,maxOffer:v.maxOffer,profit:v.profit??null,pct:v.pct??null,kind:v.kind??null});}
 cases.push({settings:si,bundle:bi,stats,vinted,totals:t,verdicts});
}
const out={_comment:"Golden answers from shared/runtime/pricing.js. Desktop (pricing.test.mjs) and Android (PricingParityTest.kt) must both reproduce them. Regenerate with: node shared/tests/make-pricing-golden.cjs",
 sources:sourceSettings.map(settings=>({settings,order:P.sourceOrder(settings),on:P.sources(settings)})),
 settings,bundles,gbp:[0,1.5,12.345,-3.2,null].map(n=>[n,P.gbp(n==null?NaN:n)]),signed:[0,2.5,-2.5].map(n=>[n,P.signed(n)]),cases};
require('fs').writeFileSync(require('path').join(__dirname,'pricing-golden.json'),JSON.stringify(out,null,1));
