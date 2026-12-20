import {wrap,json,method,body,login,authenticate} from '../lib/core.mjs';
export default wrap(async req=>{
 if(req.method==='GET'){authenticate(req);return json({authenticated:true})}
 method(req);const b=await body(req);const {cookie}=login(req,b.code);return json({authenticated:true},200,{'Set-Cookie':cookie});
});

export const config={path:["/api/session","/.netlify/functions/session"],rateLimit:{windowLimit:8,windowSize:60,aggregateBy:["ip","domain"]}};
