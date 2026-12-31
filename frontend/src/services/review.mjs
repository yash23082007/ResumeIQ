// Comparable, browser-only diagnostics. No generative model or stored analysis required.
const skillNames = ('PostgreSQL|Redis|Kafka|gRPC|AWS|Docker|JavaScript|TypeScript|React|Node.js|FastAPI|Python|Go|Java|Kotlin|Swift|Rust|C++|C#|.NET|SQL|MySQL|MongoDB|Git|GitHub Actions|CI/CD|Kubernetes|GraphQL|REST API|Django|Express|Angular|Vue|Next.js|Tailwind CSS|Azure|GCP|Terraform|Linux|Spark|Hadoop|Snowflake|Airflow|Elasticsearch|Microservices|Distributed Systems|System Design|Data Structures|Machine Learning|Deep Learning|NLP|TensorFlow|PyTorch|Pandas|NumPy|R|Excel|Power BI|Tableau|Salesforce|Figma|Jira|Scrum|Agile|HTML|CSS|Ruby|Rails|PHP|Spring Boot|Scala|Jenkins|Ansible|Prometheus|Grafana|WebSocket|SQLite|React Native|Flutter|Bash|S3|EC2|Lambda|BigQuery|Databricks|dbt|NoSQL|RabbitMQ|TCP/IP|OpenAPI|OAuth|Selenium|Playwright|Jest|JUnit|SAP|AutoCAD|SolidWorks|MATLAB|QuickBooks|Google Analytics|SEO|Photoshop|Illustrator|Financial Modeling|Project Management').split('|');
const aliases = {
  PostgreSQL:['postgres','psql'], Kubernetes:['k8s'], JavaScript:['js','es6'],
  TypeScript:['ts'], 'Node.js':['nodejs'], 'REST API':['rest','restful','rest apis'],
  'CI/CD':['ci-cd','cicd'], 'Machine Learning':['ml'], AWS:['amazon web services'],
  GCP:['google cloud platform'], Go:['golang'], 'Next.js':['nextjs'],
};
const escape = s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const terms = skillNames.map(name => [name, new RegExp('(?:^|[^a-z0-9])(?:'+[name,...(aliases[name]||[])].map(escape).join('|')+')(?![a-z0-9])',name==='Go'||name==='R'?'':'i')]);

export function matchSkills(text,job){
  const matched=[],missing=[];
  for(const [name,re] of terms) if(re.test(job)) (re.test(text)?matched:missing).push(name);
  const total=matched.length+missing.length;
  return {matched,missing,matchedCount:matched.length,total,score:total?Math.round(100*matched.length/total):null};
}

const bullet=/^\s*(?:[•*▪◦·–—-]|\d+[.)])\s*/;
const weak=/^(?:responsible for|helped|assisted|worked on|involved in|was responsible)/i;
const email=/[\w.+-]+@[\w.-]+\.\w+/;
function claims(text){
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  const bullets=lines.filter(l=>bullet.test(l));
  return (bullets.length?bullets:lines.filter(l=>l.length>32&&!email.test(l))).map(l=>l.replace(bullet,''));
}

export function diagnostics(text){
  const lines=claims(text);
  const percent=test=>Math.round(100*lines.filter(test).length/Math.max(1,lines.length));
  const ownership=percent(l=>!weak.test(l)&&/^[a-z-]+ed\b|^(?:led|wrote|ran|grew|cut|drove|co-wrote|built|won|made|manage|lead|design|develop|create|build)\b/i.test(l));
  const clarity=percent(l=>!weak.test(l)&&l.split(/\s+/).length<=22);
  const metrics=percent(l=>/\b\d+(?:[.,]\d+)?(?:%|\b|[km]\b)/i.test(l));
  const impact=percent(l=>/\b(?:improv|increas|reduc|accelerat|rais|boost|sav|cut|grew|decreas|lower|eliminat|achiev|deliver)/i.test(l));
  const ats=20*[email,/\d[\d ()+.-]{7,}\d/,/experience|employment|work history/i,/education|degree/i,/skills|technologies/i].filter(re=>re.test(text)).length;
  const axes={ownership,clarity,metrics,impact,ats};
  return {...axes,overall:Math.round(Object.values(axes).reduce((a,b)=>a+b,0)/5)};
}

export function skillPassage(text,name){
  const related = [
    [/kafka|rabbitmq/i,/stream|messag|event|pipeline/i],
    [/grpc|rest|graphql/i,/api|service|protocol|network/i],
    [/redis|sql|mongo/i,/database|query|cache|storage|data/i],
    [/docker|kubernetes|aws|cloud|azure|terraform/i,/deploy|infrastructure|cloud|pipeline/i],
    [/react|css|javascript|typescript/i,/web|dashboard|interface|frontend/i],
  ].find(([re])=>re.test(name));
  const lines=claims(text);
  return lines.find(l=>related?.[1].test(l))||lines[0]||text.split('\n')[0];
}

export function localReview(text){
  const items=[];
  function add(line,severity,title,critique,suggested_fix,category){
    items.push({resume_quote:line,severity,title,critique,suggested_fix,category});
  }
  if(!email.test(text)) add(text.split('\n')[0],'high','Check contact details','No email was detected in the extracted text.','Check whether your contact details are selectable text.','ATS');
  for(const line of claims(text)){
    if(weak.test(line)) add(line,'high','Specify your contribution','The opening leaves your part in the work unclear.','Name the task you performed and keep shared credit explicit.','Ownership');
    else if(line.split(/\s+/).length>25) add(line,'medium','Shorten this bullet','The main action competes with several details.','Keep one action and its outcome together.','Clarity');
    else if(!/\d/.test(line)) add(line,'medium','Explain the outcome','This passage gives no measurable scope.','Include a verified outcome or describe who benefited.','Impact');
  }
  if(!items.length) add(claims(text)[0]||text.split('\n')[0],'low','Check your strongest evidence','The basic wording checks found no high-priority issues.','Make sure the first example fits the target role.','Relevance');
  return {items:items.slice(0,8)};
}

export function layoutIssues(text){
  const issues=[];
  if(!email.test(text)) issues.push('No email detected in extracted text.');
  if(/\S[ \t]{5,}\S/m.test(text)) issues.push('Possible columns. Check reading order across each wide gap.');
  if(/(?:19|20)\d{2}(?:19|20)\d{2}|(?:19|20)\d{2}present/i.test(text)) issues.push('Possible merged dates. Check date separators.');
  return issues;
}
