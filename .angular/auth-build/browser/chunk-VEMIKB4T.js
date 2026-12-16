import{a as ue}from"./chunk-KUV52D4B.js";import{a as oe,b as ae,c as le}from"./chunk-NEMLUI3Z.js";import{d as se}from"./chunk-PYPKGWEA.js";import{a as ce,d as de,e as q,g as J,i as N,j as V,m as pe}from"./chunk-ESSUVCO3.js";import{A as Q,Bd as C,C as v,S as te,U as ie,V as re,Z as x,a as Y,ca as k,f as _,g as M,k as P,l as O,p as Z,pd as ne,q as h,td as H,w as F,y as ee}from"./chunk-TBK37J6R.js";import{g as z}from"./chunk-TSRGIXR5.js";var ke=25e3;function me(l){let e=l,t=typeof e?.status=="number"?e.status:null,r=e?.error,i=r&&typeof r=="object"?r:null,s=typeof i?.code=="string"?i.code:typeof e?.code=="string"?e.code:null,o=typeof i?.phase=="string"?i.phase:null,a=typeof i?.submittedToPrinter=="boolean"?i.submittedToPrinter:null,p=typeof i?.outcomeUncertain=="boolean"?i.outcomeUncertain:null;return a===!1&&p!==!0?{outcome:"failed",code:s,phase:o,submittedToPrinter:!1,outcomeUncertain:!1}:p===!0||s==="PRINTER_SUBMIT_TIMEOUT"?{outcome:"unknown",code:s,phase:o,submittedToPrinter:a??!0,outcomeUncertain:!0}:e?.name==="TimeoutError"||t===0||t===502||t===504?{outcome:"unknown",code:s??(e?.name==="TimeoutError"?"CLIENT_PRINT_TIMEOUT":"PRINT_TRANSPORT_ERROR"),phase:o??"transport",submittedToPrinter:a,outcomeUncertain:!0}:t!==null&&t>=400&&t<500?{outcome:"failed",code:s,phase:o??"validation",submittedToPrinter:!1,outcomeUncertain:!1}:t===503?{outcome:"unknown",code:s??"SERVICE_UNAVAILABLE",phase:o??"transport",submittedToPrinter:a,outcomeUncertain:!0}:{outcome:"failed",code:s,phase:o,submittedToPrinter:a,outcomeUncertain:!1}}var U=class l{http=k(H);baseUrl=C.printBaseUrl;printHtml(e){return this.http.post(`${this.baseUrl}/Print/html`,e).pipe(Z(ke),h(t=>t?.success!==!1),v(t=>(console.error("[LocalPrintService] printHtml failed",t),O(()=>t))))}static \u0275fac=function(t){return new(t||l)};static \u0275prov=x({token:l,factory:l.\u0275fac,providedIn:"root"})};var L=class l{http=k(H);base=`${C.baseUrl}/Gate`;openGate(e){let t={controllerId:String(e.controllerId).trim(),operationType:e.operationType,requestId:e.requestId?.trim()||ce()};return e.ticketId&&(t.ticketId=e.ticketId),this.http.post(`${this.base}/open`,t,{observe:"response"}).pipe(h(r=>this.normalizeHttpResponse(r)))}getOperation(e){return this.http.get(`${this.base}/operations/${encodeURIComponent(e)}`,{observe:"response"}).pipe(h(t=>this.normalizeHttpResponse(t)))}listOperations(e={}){let t=new ne;return e.ticketId&&(t=t.set("ticketId",e.ticketId)),e.controllerId!=null&&String(e.controllerId).trim()!==""&&(t=t.set("controllerId",String(e.controllerId).trim())),e.status&&(t=t.set("status",e.status)),this.http.get(`${this.base}/operations`,{params:t}).pipe(h(r=>Array.isArray(r)?r.map(i=>q(i)):[]))}retryOperation(e){return this.http.post(`${this.base}/operations/${encodeURIComponent(e)}/retry`,{},{observe:"response"}).pipe(h(t=>this.normalizeHttpResponse(t)),v(t=>t?.status===409?t?.error?.operationId||t?.error?.OperationId?this.getOperation(e).pipe(v(()=>O(()=>t))):this.getOperation(e).pipe(v(()=>O(()=>t))):O(()=>t)))}reconcileNonExecution(e,t){let r=String(t??"").trim();return r?r.length>500?O(()=>new Error("Reconciliation evidence must be 500 characters or fewer.")):this.http.post(`${this.base}/operations/${encodeURIComponent(e)}/reconcile-non-execution`,{evidence:r}).pipe(h(i=>q(i))):O(()=>new Error("Reconciliation evidence is required."))}normalizeHttpResponse(e){let t=e.body?q(e.body):null;return e.clone({body:t})}static \u0275fac=function(t){return new(t||l)};static \u0275prov=x({token:l,factory:l.\u0275fac,providedIn:"root"})};var ge="npark_active_gate_operations_v2",K="npark_pending_exit_request_v1",fe=class l{auth=k(se);get storageKey(){return this.auth.getGateData()?.gateType!==1?ge:`${ge}:${this.auth.getGateId()??""}:${this.auth.userId??""}`}api=k(L);hub=k(ue);operationsById=new Map;operationsSubject=new M([]);operationUpdatesSubject=new M(null);subscriptions=new Y;pollingSubs=new Map;operations$=this.operationsSubject.asObservable();operationUpdates$=this.operationUpdatesSubject.asObservable().pipe(Q(e=>e!==null));constructor(){this.subscriptions.add(this.hub.gateOperationStatusChanged$.subscribe(e=>{this.upsertOperation(e,!1)})),this.subscriptions.add(this.hub.reconnected$.subscribe(()=>{this.refreshAllUnresolved()}))}ngOnDestroy(){this.subscriptions.unsubscribe(),this.stopAllPolling()}upsertOperation(e,t=!0){if(!e?.operationId)return e;let r=this.operationsById.get(e.operationId);return pe(r,e,t)?(this.operationsById.set(e.operationId,e),this.syncPersistedRef(e),this.emitSnapshot(e),J(e.status)&&this.stopPolling(e.operationId),e):r}getById(e){return this.operationsById.get(e)}getLatestForTicket(e){let t=String(e).toLowerCase(),r;for(let i of this.operationsById.values())i.ticketId&&String(i.ticketId).toLowerCase()===t&&(!r||i.createdAtUtc>r.createdAtUtc)&&(r=i);return r}startPolling(e,t=2e3,r=20){if(!e)return;let i=this.operationsById.get(e);if(i&&J(i.status)){this.stopPolling(e);return}this.stopPolling(e);let s=0,o=ee(t).pipe(ie(()=>{let a=this.operationsById.get(e);return a&&!V(a.status)?!1:(s++,s<=r)}),te(()=>this.api.getOperation(e).pipe(h(a=>a.body),v(()=>P(null)))),Q(a=>a!==null),re(a=>this.upsertOperation(a,!0))).subscribe({complete:()=>{this.pollingSubs.delete(e)}});this.pollingSubs.set(e,o)}stopPolling(e){let t=this.pollingSubs.get(e);t&&(t.unsubscribe(),this.pollingSubs.delete(e))}resetSession(){this.stopAllPolling(),this.operationsById.clear(),this.operationsSubject.next([]),this.operationUpdatesSubject.next(null)}stopAllPolling(){for(let e of this.pollingSubs.values())e.unsubscribe();this.pollingSubs.clear()}refreshOperation(e){return this.api.getOperation(e).pipe(h(t=>t.body?this.upsertOperation(t.body,!0):null),v(()=>P(this.operationsById.get(e)??null)))}recoverForGate(e,t,r){let i=this.readPersistedRefs().filter(s=>!e||String(s.gateId).toLowerCase()===String(e).toLowerCase());return this.api.listOperations({ticketId:r??void 0,controllerId:t??void 0}).pipe(h(s=>{let o=[];for(let a of s){let p=this.upsertOperation(a,!0);o.push(p),V(p.status)&&this.startPolling(p.operationId)}for(let a of i)!this.operationsById.has(a.operationId)&&N(a.status)&&this.refreshOperation(a.operationId).subscribe();return o}),v(()=>P([])))}refreshAllUnresolved(){let e=new Set;for(let t of this.operationsById.values())N(t.status)&&e.add(t.operationId);for(let t of this.readPersistedRefs())N(t.status)&&e.add(t.operationId);for(let t of e)this.refreshOperation(t).subscribe()}getPersistedRefsForGate(e){return this.readPersistedRefs().filter(t=>String(t.gateId).toLowerCase()===String(e).toLowerCase())}clearPersistedOperation(e){let t=this.readPersistedRefs().filter(r=>r.operationId!==e);this.writePersistedRefs(t)}savePendingExitRequest(e){let t={requestId:String(e.requestId??"").trim(),ticketId:String(e.ticketId??"").trim(),gateId:String(e.gateId??"").trim(),userId:String(e.userId??"").trim(),createdAtUtc:String(e.createdAtUtc??"").trim()||new Date().toISOString()};if(!t.requestId||!t.ticketId)return t;let r=this.readPendingExitRequests().filter(i=>!(this.sameScopeKey(i.userId,t.userId)&&this.sameScopeKey(i.gateId,t.gateId)&&this.sameScopeKey(i.ticketId,t.ticketId)));return r.unshift(t),this.writePendingExitRequests(r.slice(0,20)),t}getPendingExitRequest(e,t,r){let i=String(r??"").trim();return i?this.readPendingExitRequests().find(s=>this.sameScopeKey(s.userId,e)&&this.sameScopeKey(s.gateId,t)&&this.sameScopeKey(s.ticketId,i))??null:null}getPendingExitRequestsForContext(e,t){return this.readPendingExitRequests().filter(r=>this.sameScopeKey(r.userId,e)&&this.sameScopeKey(r.gateId,t))}clearPendingExitRequest(e,t,r,i){let s=String(r??"").trim();if(!s)return;let o=i?String(i).trim():null,a=this.readPendingExitRequests().filter(p=>this.sameScopeKey(p.userId,e)&&this.sameScopeKey(p.gateId,t)&&this.sameScopeKey(p.ticketId,s)?o?!this.sameScopeKey(p.requestId,o):!1:!0);this.writePendingExitRequests(a)}sameScopeKey(e,t){return String(e??"").trim().toLowerCase()===String(t??"").trim().toLowerCase()}readPendingExitRequests(){if(typeof sessionStorage>"u")return[];try{let e=sessionStorage.getItem(K);if(!e)return[];let t=JSON.parse(e);return(Array.isArray(t)?t:t&&typeof t=="object"?[t]:[]).filter(i=>!!i&&typeof i=="object"&&typeof i.requestId=="string"&&i.requestId.trim().length>0&&typeof i.ticketId=="string"&&i.ticketId.trim().length>0).map(i=>({requestId:i.requestId.trim(),ticketId:i.ticketId.trim(),gateId:String(i.gateId??"").trim(),userId:String(i.userId??"").trim(),createdAtUtc:String(i.createdAtUtc??"").trim()||new Date().toISOString()}))}catch{return[]}}writePendingExitRequests(e){if(!(typeof sessionStorage>"u"))try{e.length===0?sessionStorage.removeItem(K):sessionStorage.setItem(K,JSON.stringify(e))}catch{}}emitSnapshot(e){this.operationsSubject.next(Array.from(this.operationsById.values())),this.operationUpdatesSubject.next(e)}syncPersistedRef(e){let t=this.readPersistedRefs().filter(r=>r.operationId!==e.operationId);N(e.status)&&t.unshift({gateId:e.gateId,controllerId:e.controllerId,entryRequestId:e.entryRequestId??null,ticketId:e.ticketId,operationId:e.operationId,operationType:e.operationType,status:e.status,completionMode:e.completionMode,updatedAtUtc:new Date().toISOString()}),this.writePersistedRefs(t.slice(0,20))}readPersistedRefs(){try{let e=localStorage.getItem(this.storageKey);if(!e)return[];let t=JSON.parse(e);return Array.isArray(t)?t:[]}catch{return[]}}writePersistedRefs(e){try{localStorage.setItem(this.storageKey,JSON.stringify(e))}catch{}}static \u0275fac=function(t){return new(t||l)};static \u0275prov=x({token:l,factory:l.\u0275fac,providedIn:"root"})};var he=class l{conn;startPromise;vehicleDetectedSubject=new _;vehicleDetected$=this.vehicleDetectedSubject.asObservable();mqttCaptureDetectedSubject=new _;mqttCaptureDetected$=this.mqttCaptureDetectedSubject.asObservable();start(){return z(this,null,function*(){if(this.conn?.state===oe.Connected)return;if(this.startPromise)return this.startPromise;this.conn=new le().withUrl(C.lprHubUrl,{transport:ae.WebSockets,withCredentials:!1}).withAutomaticReconnect().build();let e=this.conn;return this.registerHandlers(),this.startPromise=this.conn.start().catch(t=>{throw console.error("LprSignalR: Connection failed",t),t}).finally(()=>{this.conn===e&&(this.startPromise=void 0)}),this.startPromise})}stop(){return z(this,null,function*(){if(!this.conn)return;let e=this.conn;this.conn=void 0,this.startPromise=void 0,e.off("lprVehicleDetected"),e.off("mqttCaptureDetected"),yield e.stop()})}registerHandlers(){this.conn&&(this.conn.off("lprVehicleDetected"),this.conn.on("lprVehicleDetected",e=>{let t={gateId:e?.gateId??e?.GateId??"",vehicleNumber:e?.vehicleNumber??e?.VehicleNumber??""};!t.gateId||!t.vehicleNumber||this.vehicleDetectedSubject.next(t)}),this.conn.off("mqttCaptureDetected"),this.conn.on("mqttCaptureDetected",e=>{let t=e?.operationStatus??e?.OperationStatus,r={deviceId:String(e?.deviceId??e?.DeviceId??"").trim(),captureId:this.toBoolean(e?.captureId??e?.CaptureId),operationId:e?.operationId??e?.OperationId??null,operationStatus:t!=null?de(t):null,ticketId:e?.ticketId??e?.TicketId??null,isValidForExit:this.toOptionalBoolean(e?.isValidForExit??e?.IsValidForExit),ticketExited:this.toOptionalBoolean(e?.ticketExited??e?.TicketExited),gateOpened:this.toOptionalBoolean(e?.gateOpened??e?.GateOpened),workflowSucceeded:this.toOptionalBoolean(e?.workflowSucceeded??e?.WorkflowSucceeded),openGateTopic:String(e?.openGateTopic??e?.OpenGateTopic??""),openGatePayload:String(e?.openGatePayload??e?.OpenGatePayload??""),errorCode:e?.errorCode??e?.ErrorCode??null,errorMessage:e?.errorMessage??e?.ErrorMessage??null};r.deviceId&&(!r.captureId&&!r.operationId&&!r.errorCode&&!r.ticketExited||this.mqttCaptureDetectedSubject.next(r))}))}toBoolean(e){return typeof e=="boolean"?e:typeof e=="number"?e===1:typeof e=="string"?e.trim().toLowerCase()==="true":!1}toOptionalBoolean(e){if(e!=null)return this.toBoolean(e)}static \u0275fac=function(t){return new(t||l)};static \u0275prov=x({token:l,factory:l.\u0275fac,providedIn:"root"})};var A=new Uint8Array(512),W=new Uint8Array(256);(function(){let e=1;for(let t=0;t<255;t++)A[t]=e,W[e]=t,e<<=1,e&256&&(e^=285);for(let t=255;t<512;t++)A[t]=A[t-255]})();function be(l,e){return l===0||e===0?0:A[W[l]+W[e]]}function Se(l){let e=new Uint8Array([1]);for(let t=0;t<l;t++){let r=new Uint8Array(e.length+1);for(let i=0;i<e.length;i++)r[i]^=e[i],r[i+1]^=be(e[i],A[t]);e=r}return e}function Re(l,e){let t=Se(e),r=new Uint8Array(e);for(let i=0;i<l.length;i++){let s=l[i]^r[0];r.copyWithin(0,1),r[e-1]=0;for(let o=0;o<e;o++)r[o]^=be(t[o+1],s)}return r}var Pe=[{version:1,size:21,dataCodewords:16,ecPerBlock:10,blocks:1,alignments:[]},{version:2,size:25,dataCodewords:28,ecPerBlock:16,blocks:1,alignments:[6,18]},{version:3,size:29,dataCodewords:44,ecPerBlock:26,blocks:1,alignments:[6,22]},{version:4,size:33,dataCodewords:64,ecPerBlock:18,blocks:2,alignments:[6,26]},{version:5,size:37,dataCodewords:86,ecPerBlock:24,blocks:2,alignments:[6,30]},{version:6,size:41,dataCodewords:108,ecPerBlock:16,blocks:4,alignments:[6,34]}],Oe=[21522,20773,24188,23371,17913,16590,20375,19104];function Te(l){let e=new TextEncoder().encode(l),t=Pe.find(n=>e.length+2<=n.dataCodewords);if(!t)return null;let r=[],i=(n,c)=>{for(let d=c-1;d>=0;d--)r.push(n>>d&1)};i(4,4),i(e.length,8);for(let n of e)i(n,8);let s=t.dataCodewords*8,o=Math.min(4,s-r.length);for(i(0,o);r.length%8!==0;)r.push(0);let a=[236,17],p=0;for(;r.length<s;)i(a[p++&1],8);let f=new Uint8Array(t.dataCodewords);for(let n=0;n<t.dataCodewords;n++){let c=0;for(let d=0;d<8;d++)c=c<<1|r[n*8+d];f[n]=c}let g=Math.floor(t.dataCodewords/t.blocks),S=[],w=[];for(let n=0;n<t.blocks;n++){let c=f.slice(n*g,(n+1)*g);S.push(c),w.push(Re(c,t.ecPerBlock))}let y=[];for(let n=0;n<g;n++)for(let c=0;c<t.blocks;c++)y.push(S[c][n]);for(let n=0;n<t.ecPerBlock;n++)for(let c=0;c<t.blocks;c++)y.push(w[c][n]);let u=t.size,I=Array.from({length:u},()=>new Uint8Array(u)),b=Array.from({length:u},()=>new Uint8Array(u)),$=(n,c,d)=>{n<0||n>=u||c<0||c>=u||(I[n][c]=d?1:0,b[n][c]=1)},D=(n,c)=>{for(let d=-1;d<=7;d++)for(let m=-1;m<=7;m++){let R=n+d,E=c+m;if(R<0||R>=u||E<0||E>=u)continue;let xe=d>=0&&d<=6&&m>=0&&m<=6&&(d===0||d===6||m===0||m===6||d>=2&&d<=4&&m>=2&&m<=4);$(R,E,xe)}};D(0,0),D(0,u-7),D(u-7,0);for(let n of t.alignments)for(let c of t.alignments)if(!b[n][c])for(let d=-2;d<=2;d++)for(let m=-2;m<=2;m++){let R=Math.max(Math.abs(d),Math.abs(m))!==1;$(n+d,c+m,R)}for(let n=8;n<u-8;n++)b[6][n]||$(6,n,n%2===0),b[n][6]||$(n,6,n%2===0);$(u-8,8,!0);for(let n=0;n<9;n++)b[8][n]||(b[8][n]=1),b[n][8]||(b[n][8]=1);for(let n=u-8;n<u;n++)b[8][n]||(b[8][n]=1),b[n][8]||(b[n][8]=1);let we=0,G=0,Ie=y.length*8,B=!0;for(let n=u-1;n>=1;n-=2){n===6&&(n=5);for(let c=0;c<u;c++){let d=B?u-1-c:c;for(let m=0;m<2;m++){let R=n-m;if(b[d][R])continue;let E=0;G<Ie&&(E=y[G>>3]>>7-(G&7)&1,G++),(d+R)%2===0&&(E^=1),I[d][R]=E}}B=!B}let T=Oe[we];for(let n=0;n<=5;n++)I[8][n]=T>>14-n&1;I[8][7]=T>>8&1,I[8][8]=T>>7&1,I[7][8]=T>>6&1;for(let n=9;n<15;n++)I[14-n][8]=T>>14-n&1;for(let n=0;n<8;n++)I[u-1-n][8]=T>>14-n&1;for(let n=8;n<15;n++)I[8][u-15+n]=T>>14-n&1;return I}function ve(l,e=240){let t=String(l??"").trim();if(!t)return null;let r=Te(t);if(!r)return null;let i=r.length,s=4,o=i+s*2;if(typeof document<"u"){let f=document.createElement("canvas"),g=Math.max(4,Math.floor(e/o)),S=o*g;f.width=S,f.height=S;let w=f.getContext("2d");if(w){w.fillStyle="#ffffff",w.fillRect(0,0,S,S),w.fillStyle="#000000";for(let y=0;y<i;y++)for(let u=0;u<i;u++)r[y][u]&&w.fillRect((u+s)*g,(y+s)*g,g,g);return f.toDataURL("image/png")}}let a=[];for(let f=0;f<i;f++)for(let g=0;g<i;g++)r[f][g]&&a.push(`<rect x="${g+s}" y="${f+s}" width="1" height="1"/>`);let p=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${o} ${o}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${a.join("")}</g></svg>`;return`data:image/svg+xml;base64,${btoa(p)}`}var X="npark_issued_qr_cache_v1",Ee=60,ye=class l{localPrint=k(U);qrCache=new Map;clearSession(){this.qrCache.clear(),sessionStorage.removeItem(X)}cacheTicketQr(e,t,r){if(!r)return;let i=[e,t].filter(s=>s!=null&&String(s).trim().length>0).map(s=>String(s).trim().toLowerCase());if(i.length){for(let s of i)this.qrCache.set(s,r);try{let s=this.readPersistedQrCache();for(let p of i)s[p]=r;let o=Object.entries(s),a=Object.fromEntries(o.slice(-Ee));sessionStorage.setItem(X,JSON.stringify(a))}catch{}}}getCachedTicketQr(e,t){let r=[e,t].filter(s=>s!=null&&String(s).trim().length>0).map(s=>String(s).trim().toLowerCase());for(let s of r){let o=this.qrCache.get(s);if(o)return o}let i=this.readPersistedQrCache();for(let s of r)if(i[s])return this.qrCache.set(s,i[s]),i[s];return null}resolveTicketQrImage(e){let t=this.normalizeQrImage(e.qrCode);if(t)return t;let r=this.getCachedTicketQr(e.ticketId,e.ticketNumber);if(r)return r;let i=(e.ticketNumber||(e.ticketId!=null?String(e.ticketId):"")).trim();return i?ve(i):null}readPersistedQrCache(){try{let e=sessionStorage.getItem(X);if(!e)return{};let t=JSON.parse(e);return t&&typeof t=="object"?t:{}}catch{return{}}}printHtmlJobs(e){return e.length?F(e.map(t=>this.localPrint.printHtml(t))):P([])}printHtmlJobsDetailed(e){return e.length?F(e.map(t=>this.localPrint.printHtml(t).pipe(h(r=>({job:t,success:r===!0,outcome:r===!0?"succeeded":"failed",outcomeUncertain:!1})),v(r=>{let i=me(r);return P({job:t,success:!1,outcome:i.outcome,error:r,errorCode:i.code,phase:i.phase,submittedToPrinter:i.submittedToPrinter,outcomeUncertain:i.outcomeUncertain})})))):P([])}normalizeQrImage(e){if(!e)return null;if(Array.isArray(e))try{let i=String.fromCharCode(...e);return`data:image/png;base64,${btoa(i)}`}catch(i){return console.error("Failed to convert QR byte array to base64:",i),null}let t=String(e).trim();if(/^(data:image\/|blob:|https?:\/\/)/i.test(t))return t;let r=t.replace(/\s+/g,"");if(/^[0-9A-Fa-f]+$/.test(r))try{return`data:image/png;base64,${this.hexToBase64(r)}`}catch(i){return console.error("Failed to convert HEX to base64:",i),null}return/^[A-Za-z0-9+/=]+$/.test(r)?`data:image/png;base64,${r}`:null}buildEntryIssuedTicketJobs(e){let t=this.formatEntryIssuedCreatedAt(e.lastIssuedCreatedAt),r=e.isExitGate?"\u062E\u0631\u0648\u062C":"\u062F\u062E\u0648\u0644",i=e.isExitGate?"\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062E\u0631\u0648\u062C:":"\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062F\u062E\u0648\u0644:",s=e.qrPrinterName?.trim(),o=e.receiptPrinterName?.trim(),a=[];return e.printQrEnabled&&e.currentIssuedQr&&e.currentIssuedQrType==="image"&&s&&a.push({printerName:s,htmlContent:this.buildEntryQrTicketPrintHtml({imgSrc:e.currentIssuedQr,createdAt:t,gateNumber:e.gateNumber,gateTypeLabel:r,ticketInfo:e.lastIssuedTicketInfo,vehicleNumber:e.lastIssuedVehicleNumber,dateTimeLabel:i}),jobName:`QR-Ticket-${e.lastIssuedTicketId??"unknown"}`}),e.printReceiptEnabled&&o&&a.push({printerName:o,htmlContent:this.buildEntryFeesTicketPrintHtml({createdAt:t,gateNumber:e.gateNumber,gateTypeLabel:r,ticketInfo:e.lastIssuedTicketInfo,vehicleNumber:e.lastIssuedVehicleNumber,price:e.lastIssuedPrice,dateTimeLabel:i}),jobName:`Receipt-Ticket-${e.lastIssuedTicketId??"unknown"}`}),a}buildEntryCollectSummaryJob(e){let t=e.receiptPrinterName?.trim();return!t||!e.printReceiptEnabled?null:{printerName:t,htmlContent:this.buildCompactCollectSummaryReceiptHtml(e.summary,e.gateNumber,e.gateTypeLabel),jobName:`Daily-Collect-${e.summary.gateId||"gate"}-${e.summary.date||Date.now()}`}}buildCompactCollectSummaryReceiptHtml(e,t,r){let i=e.ticketCollectDetails||[],s=this.escapeHtml(String(t)),o=this.escapeHtml(r),a=i.length?`<div class="ticket-lines">
          ${i.map((p,f)=>{let g=this.escapeHtml(p.ticketNumber||p.ticketId||"---"),S=this.escapeHtml(p.vehicleNumber||p.cardNumber||p.source||"---"),w=this.formatReceiptTime(p.startDate),y=this.formatReceiptTime(p.endDate);return`
                <div class="ticket-line">
                  <span class="ticket-index">${f+1}</span>
                  <span class="ticket-code">${g}</span>
                  <span class="ticket-vehicle">${S}</span>
                  <span class="ticket-time">${w}-${y}</span>
                  <span class="ticket-amount">${this.formatReceiptMoney(p.price)}</span>
                </div>
              `}).join("")}
        </div>`:'<div class="empty-line">&#1604;&#1575; &#1578;&#1608;&#1580;&#1583; &#1578;&#1601;&#1575;&#1589;&#1610;&#1604; &#1578;&#1584;&#1575;&#1603;&#1585;</div>';return`
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.25;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            width: 80mm;
            margin: 0;
            padding: 1.5mm;
            color: #000;
            background: #fff;
            direction: rtl;
            font-family: Tahoma, Arial, sans-serif;
            font-weight: 900;
          }

          .receipt {
            width: 100%;
            border: 0.6mm solid #000;
            border-radius: 1.2mm;
            padding: 1.5mm;
          }

          .header {
            text-align: center;
            border-bottom: 0.35mm solid #000;
            padding-bottom: 1mm;
            margin-bottom: 1mm;
          }

          .title {
            font-size: 17px;
            line-height: 1.25;
          }

          .subtitle {
            margin-top: 0.5mm;
            font-size: 11px;
          }

          .summary-row {
            display: flex;
            justify-content: space-between;
            gap: 1mm;
            border-bottom: 0.25mm dashed #000;
            padding-bottom: 1mm;
            margin-bottom: 1mm;
            font-size: 12px;
            line-height: 1.25;
          }

          .summary-row strong {
            direction: ltr;
          }

          .ticket-lines {
            border: 0.35mm solid #000;
            border-radius: 0.8mm;
            overflow: hidden;
          }

          .ticket-line {
            display: grid;
            grid-template-columns: 4.5mm minmax(14mm, 1.1fr) minmax(11mm, 0.85fr) minmax(16mm, 1fr) minmax(13mm, 0.8fr);
            align-items: center;
            gap: 0.7mm;
            min-height: 6.2mm;
            border-bottom: 0.2mm solid #000;
            padding: 0.7mm 0.6mm;
            font-size: 10px;
            line-height: 1.22;
            white-space: nowrap;
          }

          .ticket-line:last-child {
            border-bottom: none;
          }

          .ticket-index,
          .ticket-code,
          .ticket-vehicle,
          .ticket-time,
          .ticket-amount {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .ticket-index {
            text-align: center;
          }

          .ticket-code,
          .ticket-vehicle,
          .ticket-time,
          .ticket-amount {
            direction: ltr;
            text-align: left;
          }

          .ticket-code,
          .ticket-amount {
            font-size: 9.5px;
          }

          .empty-line {
            text-align: center;
            padding: 2mm 1mm;
            border: 0.4mm dashed #000;
            font-size: 13px;
          }

          .footer {
            text-align: center;
            font-size: 11px;
            margin-top: 1mm;
            padding-top: 0.8mm;
            border-top: 0.25mm dashed #000;
          }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <div class="title">&#1573;&#1610;&#1589;&#1575;&#1604; &#1578;&#1581;&#1589;&#1610;&#1604;</div>
            <div class="subtitle">NPark Management System</div>
          </div>

          <div class="summary-row">
            <span>&#1585;&#1602;&#1605; &#1575;&#1604;&#1576;&#1608;&#1575;&#1576;&#1577;: <strong>${s}</strong></span>
            <span>&#1606;&#1608;&#1593; &#1575;&#1604;&#1576;&#1608;&#1575;&#1576;&#1577;: <strong>${o}</strong></span>
          </div>

          <div class="summary-row">
            <span>&#1593;&#1583;&#1583; &#1575;&#1604;&#1578;&#1584;&#1575;&#1603;&#1585;: <strong>${i.length}</strong></span>
            <span>&#1575;&#1604;&#1573;&#1580;&#1605;&#1575;&#1604;&#1610;: <strong>${this.formatReceiptMoney(e.totalAmount)}</strong></span>
          </div>

          ${a}

          <div class="footer">
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`}formatEntryIssuedCreatedAt(e){return e?new Date(e).toLocaleString("ar-EG",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}):"\u2014"}buildEntryQrTicketPrintHtml(e){let t=e.vehicleNumber?`
                <div class="info-item">
                  <span class="label">\u0631\u0642\u0645 \u0627\u0644\u0645\u0631\u0643\u0628\u0629:</span>
                  <span class="value">${this.escapeHtml(e.vehicleNumber)}</span>
                </div>
      `:"";return`
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark QR Ticket</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.25;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            margin: 0;
            padding: 0;
            font-family: Tahoma, Arial, sans-serif;
            direction: rtl;
            width: 80mm;
            height: 94mm;
            color: #000;
            background: #fff;
            font-weight: 900;
            overflow: hidden;
          }

          .rotation-wrapper {
            width: 92mm;
            height: 78mm;
            padding: 1.5mm;
            transform: rotate(90deg);
            transform-origin: top left;
            position: absolute;
            top: 1mm;
            left: 79mm; /* Move it back into view after rotation */
            display: flex;
            align-items: center;
            justify-content: center;
          }

          .ticket-wrapper {
            width: 89mm;
            border: 0.8mm solid #000;
            padding: 2.5mm 3mm;
            display: flex;
            flex-direction: column;
            gap: 2mm;
          }

          .header-line {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 3mm;
            font-size: 15px;
            font-weight: 900;
            border-bottom: 0.3mm dashed #000;
            padding-bottom: 1.8mm;
            margin-bottom: 0.8mm;
          }

          .main-row {
            display: flex;
            width: 100%;
            gap: 3.5mm;
            align-items: center;
            justify-content: space-between;
          }

          .info-side {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 2.2mm;
          }

          .info-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 3mm;
            font-size: 12.5px;
            font-weight: 900;
            line-height: 1.4;
          }

          .label {
            white-space: nowrap;
            flex-shrink: 0;
          }

          .value {
            text-align: left;
            direction: ltr;
            unicode-bidi: plaintext;
            font-size: 12.5px;
            font-weight: 900;
            white-space: nowrap;
          }

          .qr-side {
            width: 26mm;
            height: 26mm;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
          }

          .qr-side img {
            width: 100%;
            height: 100%;
            display: block;
          }

          .footer-line {
            text-align: center;
            font-size: 11px;
            font-weight: 900;
            border-top: 0.3mm dashed #000;
            padding-top: 1.5mm;
            margin-top: 0.8mm;
            letter-spacing: 0.3px;
          }
        </style>
      </head>
      <body>
        <div class="rotation-wrapper">
          <div class="ticket-wrapper">
            <div class="header-line">
              <span>\u0631\u0642\u0645 \u0627\u0644\u062A\u0630\u0643\u0631\u0629:</span>
              <span style="direction: ltr;">${e.ticketInfo||"---"}</span>
            </div>

            <div class="main-row">
              <div class="info-side">
                <div class="info-item">
                  <span class="label">${e.dateTimeLabel}</span>
                  <span class="value">${e.createdAt}</span>
                </div>
                <div class="info-item">
                  <span class="label">\u0631\u0642\u0645 \u0627\u0644\u0628\u0648\u0627\u0628\u0629:</span>
                  <span class="value">${e.gateNumber}</span>
                </div>
                <div class="info-item">
                  <span class="label">\u0646\u0648\u0639 \u0627\u0644\u0628\u0648\u0627\u0628\u0629:</span>
                  <span class="value">${e.gateTypeLabel}</span>
                </div>
                ${t}
              </div>

              <div class="qr-side">
                <img src="${e.imgSrc}" alt="QR" />
              </div>
            </div>

            <div class="footer-line">
              <div>www.niletronix.com</div>
            </div>
          </div>
        </div>
      </body>
    </html>`}buildEntryFeesTicketPrintHtml(e){let t=e.price!==null&&e.price!==void 0?`${e.price} \u062C.\u0645`:"---";return`
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Payment Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.28;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            margin: 0;
            padding: 1mm;
            font-family: Tahoma, Arial, sans-serif;
            direction: rtl;
            width: 80mm;
            font-weight: 900;
            color: #000;
          }

          .receipt-wrap {
            width: 100%;
            display: flex;
            flex-direction: column;
            gap: 1.5mm;
            border: 0.8mm solid #000;
            padding: 2mm;
            border-radius: 1.5mm;
          }

          .receipt-header {
            text-align: center;
            border-bottom: 2px solid #000;
            padding-bottom: 1.5mm;
          }

          .receipt-title {
            font-size: 22px;
            font-weight: 900;
            color: #000;
          }

          .receipt-subtitle {
            font-size: 14px;
            font-weight: 900;
            margin-top: 0.5mm;
          }

          .receipt-body {
            display: flex;
            flex-direction: column;
            gap: 1mm;
          }

          .receipt-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 16px;
            font-weight: 900;
            padding: 1mm 0;
            border-bottom: 0.2mm solid #000;
          }

          .receipt-row:last-child {
            border-bottom: none;
          }

          .receipt-label {
            font-weight: 900;
          }

          .receipt-value {
            font-weight: 900;
          }

          .total-section {
            margin-top: 1mm;
            background: #f0f0f0;
            padding: 2mm;
            border-radius: 1mm;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border: 0.6mm solid #000;
          }

          .total-label {
            font-size: 18px;
            font-weight: 900;
          }

          .total-value {
            font-size: 22px;
            font-weight: 900;
          }

          .receipt-footer {
            text-align: center;
            font-size: 12px;
            font-weight: 900;
            margin-top: 1mm;
          }
        </style>
      </head>
      <body>
        <div class="receipt-wrap">
          <div class="receipt-header">
            <div class="receipt-title">\u0625\u064A\u0635\u0627\u0644 \u062F\u0641\u0639</div>
            <div class="receipt-subtitle">NPark Management System</div>
          </div>
          
          <div class="receipt-body">
            <div class="receipt-row">
              <span class="receipt-label">\u0631\u0642\u0645 \u0627\u0644\u062A\u0630\u0643\u0631\u0629:</span>
              <span class="receipt-value">${e.ticketInfo??"---"}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">\u0631\u0642\u0645 \u0627\u0644\u0633\u064A\u0627\u0631\u0629:</span>
              <span class="receipt-value">${e.vehicleNumber??"---"}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">\u0631\u0642\u0645 \u0627\u0644\u0628\u0648\u0627\u0628\u0629:</span>
              <span class="receipt-value">${e.gateNumber}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">\u0646\u0648\u0639 \u0627\u0644\u0628\u0648\u0627\u0628\u0629:</span>
              <span class="receipt-value">${e.gateTypeLabel}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">${e.dateTimeLabel}</span>
              <span class="receipt-value" style="direction: ltr;">${e.createdAt}</span>
            </div>
          </div>

          <div class="total-section">
            <span class="total-label">\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A:</span>
            <span class="total-value">${t}</span>
          </div>

          <div class="receipt-footer">
            \u0634\u0643\u0631\u0627\u064B \u0644\u0632\u064A\u0627\u0631\u062A\u0643\u0645<br>
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`}printExitSummaryWindow(e){if(!e.scannedTicket&&!e.salarySummary)return;let t=window.open("","_blank","width=420,height=600");t&&(t.document.open(),t.document.write(this.buildExitSummaryHtml(e)),t.document.close())}buildExitSummaryHtml(e){let t=e.scannedTicket,r=e.salarySummary,i=e.t;return`
      <html>
        <head>
          <title>Exit Ticket</title>
          <style>
            *{box-sizing:border-box;color:#000!important;font-family:Tahoma,Arial,sans-serif!important;font-weight:900!important;line-height:1.35;text-rendering:geometricPrecision;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
            body{margin:0;padding:16px;font-family:Tahoma,Arial,sans-serif;color:#000;}
            .wrap{display:flex;flex-direction:column;gap:8px;}
            .row{display:flex;justify-content:space-between;font-size:17px;}
            .title{font-size:22px;font-weight:900;margin-bottom:8px;}
            .mono{font-family:Consolas,'Courier New',monospace!important;font-weight:900;}
          </style>
        </head>
        <body onload="window.print(); window.close();">
          <div class="wrap">
            <div class="title">${this.escapeHtml(i("exitTicket"))}</div>
            ${t?`
              <div class="row"><span>${this.escapeHtml(i("id"))}</span><span class="mono">${this.escapeHtml(String(t.id))}</span></div>
              <div class="row"><span>${this.escapeHtml(i("plate"))}</span><span class="mono">${this.escapeHtml(t.ticketInfo||"")}</span></div>
              <div class="row"><span>${this.escapeHtml(i("start"))}</span><span>${this.escapeHtml(new Date(t.startDate).toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(i("end"))}</span><span>${this.escapeHtml(new Date().toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(i("totalDue"))}</span><span class="mono">${t.price.toFixed(2)}</span></div>
            `:""}
            ${r?`
              <hr/>
              <div class="title">${this.escapeHtml(i("salary_total"))}</div>
              <div class="row"><span>${this.escapeHtml(i("salary_total"))}</span><span class="mono">${e.currentTotalWithSanctions.toFixed(2)}</span></div>
              <div class="row"><span>${this.escapeHtml(i("salary_enter_date"))}</span><span>${this.escapeHtml(new Date(r.enterDate).toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(i("salary_exit_valid"))}</span><span>${r.isExitValid?this.escapeHtml(i("yes")):this.escapeHtml(i("no"))}</span></div>
              <div class="row"><span>${this.escapeHtml(i("salary_cashier_collected"))}</span><span>${r.isCollectByCashier?this.escapeHtml(i("cashierCollectedShort")):this.escapeHtml(i("cashier_not_collected"))}</span></div>
            `:""}
          </div>
        </body>
      </html>
    `}escapeHtml(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;")}formatReceiptTime(e){if(!e)return"--:--";let t=new Date(e);return Number.isNaN(t.getTime())?this.escapeHtml(e):t.toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"})}formatReceiptMoney(e){return`${Number(e||0).toFixed(2)} &#1580;.&#1605;`}hexToBase64(e){let t=[];for(let r=0;r<e.length;r+=2)t.push(parseInt(e.substring(r,r+2),16));return btoa(String.fromCharCode(...t))}static \u0275fac=function(t){return new(t||l)};static \u0275prov=x({token:l,factory:l.\u0275fac,providedIn:"root"})};export{me as a,U as b,L as c,fe as d,he as e,ye as f};
