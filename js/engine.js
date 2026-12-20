/* 八十亿分之一 · 人生模拟引擎（纯逻辑，无 DOM 依赖）
 * 以真实世界的公开统计（出生率、预期寿命、婴儿死亡率、人均GDP、受教育年限等）为骨架，
 * 用本地规则与文本模板生成一段完整的人生。离线运行，不联网。 */
(function () {
  'use strict';

  var DATA = (window.LIFE_DATA && window.LIFE_DATA.countries) ? window.LIFE_DATA : { countries: [], names: {} };
  var COUNTRIES = DATA.countries;
  var NAMES = DATA.names;

  /* ---------- 工具 ---------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function r1(v) { return Math.round(v * 10) / 10; }

  function RNG(seed) {
    var s = (seed >>> 0) || 1;
    this.next = function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  RNG.prototype.range = function (a, b) { return a + this.next() * (b - a); };
  RNG.prototype.int = function (a, b) { return Math.floor(this.range(a, b + 1)); };
  RNG.prototype.pick = function (arr) { return arr[Math.floor(this.next() * arr.length)]; };
  RNG.prototype.chance = function (p) { return this.next() < p; };
  RNG.prototype.normal = function () {
    var u = Math.max(1e-9, this.next()), v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  var CHINA = window.LIFE_CHINA || null;

  function fmtMoney(v, cur) {
    cur = cur || '$';
    var neg = v < 0; v = Math.abs(v);
    var s;
    if (v >= 1e8) s = (v / 1e8).toFixed(2) + '亿';
    else if (v >= 1e4) s = (v / 1e4).toFixed(1) + '万';
    else s = Math.round(v).toString();
    return (neg ? '-' + cur : cur) + s;
  }
  function baseGdp(life) { return life.baseGdp || life.country.gdp; }
  function calYear(life) { return life.birthYear + Math.max(0, life.age); }
  function eraIncomeFactor(life) {
    if (life.world !== 'china') return 1;
    var y = calYear(life);
    if (y < 2000) return 0.28;
    if (y < 2010) return 0.5;
    if (y < 2018) return 0.78;
    return 1;
  }

  /* ---------- 国家与名字 ---------- */
  function pickCountry(rng, weightMode, exclude) {
    var total = 0, i, w;
    var ws = [];
    for (i = 0; i < COUNTRIES.length; i++) {
      var c = COUNTRIES[i];
      if (exclude && c.code === exclude) { ws.push(0); continue; }
      w = weightMode === 'birth' ? c.pop * c.birth : c.pop;
      ws.push(w); total += w;
    }
    var r = rng.next() * total, acc = 0;
    for (i = 0; i < COUNTRIES.length; i++) {
      acc += ws[i];
      if (r <= acc) return COUNTRIES[i];
    }
    return COUNTRIES[COUNTRIES.length - 1];
  }

  function pickProvince(rng) {
    var total = 0, ws = [], i;
    for (i = 0; i < CHINA.provinces.length; i++) {
      var p = CHINA.provinces[i];
      var w = p.pop * p.birth;
      ws.push(w); total += w;
    }
    var r = rng.next() * total, acc = 0;
    for (i = 0; i < CHINA.provinces.length; i++) { acc += ws[i]; if (r <= acc) return CHINA.provinces[i]; }
    return CHINA.provinces[0];
  }
  function makeChinaName(rng, gender, birthYear) {
    var decade = birthYear <= 1989 ? '80' : (birthYear <= 1999 ? '90' : (birthYear <= 2014 ? '00' : '20'));
    var pool = CHINA.given[gender][decade];
    return rng.pick(CHINA.surnames) + rng.pick(pool);
  }

  function makeName(rng, region, gender) {
    var set = NAMES[region] || NAMES.eu;
    var given = rng.pick(gender === 'm' ? set.m : set.f);
    var sur = rng.pick(set.sur);
    if (region === 'cn' || region === 'jp' || region === 'kr') return sur + given;
    return given + ' ' + sur;
  }

  /* ---------- 家庭与初始属性 ---------- */
  var TIERS = [
    { min: Infinity, label: '贫困', desc: '家里常常为下一顿饭发愁' },
    { min: 4.0, label: '温饱', desc: '日子紧巴巴，但勉强能过' },
    { min: 1.8, label: '普通', desc: '不富裕，也还过得去' },
    { min: 0.8, label: '小康', desc: '家里有一份稳定的营生' },
    { min: 0.35, label: '中产', desc: '父母有体面的工作和房子' },
    { min: 0, label: '富裕', desc: '你出生在一个什么都不缺的家庭' }
  ];

  function wealthTier(country, famWealth) {
    var ratio = famWealth / Math.max(200, country.gdp);
    for (var i = 0; i < TIERS.length; i++) if (ratio >= TIERS[i].min) return TIERS[i];
    return TIERS[TIERS.length - 1];
  }

  function createLife(opts) {
    opts = opts || {};
    var seed = (opts.seed !== undefined ? opts.seed : Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
    var rng = new RNG(seed);
    var useChina = !!CHINA;
    var birthYear = opts.birthYear || 2025;
    var province = null, country;
    if (useChina) {
      province = pickProvince(rng);
      country = Object.assign({}, CHINA.country, { life: province.life, urban: province.urban });
      country.name = CHINA.country.name; country.flag = CHINA.country.flag;
    } else {
      country = pickCountry(rng, opts.weightMode || 'birth');
    }
    var gender = rng.chance(0.512) ? 'm' : 'f';
    var name = useChina ? makeChinaName(rng, gender, birthYear) : makeName(rng, country.region, gender);
    var z = rng.normal();
    var baseWealthDiv = useChina ? province.gdp : country.gdp;
    var eraWealth = useChina ? (birthYear <= 1985 ? 0.55 : (birthYear <= 1995 ? 0.78 : (birthYear <= 2005 ? 0.95 : 1))) : 1;
    var famWealth = Math.max(useChina ? 500 : 60, baseWealthDiv * (useChina ? 1.15 : 1.3) * eraWealth * Math.exp(clamp(z, -2.2, 2.4) * 0.95));
    var tier = wealthTier(useChina ? { gdp: province.gdp } : country, famWealth);
    var urbanRate = country.urban + (useChina ? (birthYear <= 1990 ? -18 : (birthYear <= 2000 ? -8 : 0)) : 0);
    var urban = rng.chance(clamp(urbanRate, 15, 95) / 100) ? 1 : 0;
    var parentEdu = clamp(country.edu + rng.normal() * 2.2 - (tier.label === '贫困' ? 2 : 0), 0, 17);
    var tierBonus = { '贫困': -12, '温饱': -7, '普通': -1, '小康': 5, '中产': 11, '富裕': 16 }[tier.label];
    var health = clamp(50 + tierBonus * 0.7 + (urban ? 4 : -2) + rng.normal() * 11 + (country.life - 70) * 0.25, 10, 92);
    var happy = clamp(54 + tierBonus * 0.8 + rng.normal() * 12, 12, 92);
    var know = clamp(4 + parentEdu * 1.4 + urban * 4 + tierBonus * 0.2 + rng.normal() * 6 + (country.edu - 7) * 1.2, 1, 45);
    var social = clamp(42 + rng.normal() * 13 + (tier.label === '贫困' ? -2 : 2), 10, 92);

    var life = {
      version: 1,
      seed: seed,
      rng: rng,
      world: useChina ? 'china' : 'world',
      cur: useChina ? '¥' : '$',
      province: province,
      place: province ? province.name : '',
      baseGdp: province ? province.gdp : null,
      country: country,
      name: name,
      gender: gender,
      birthYear: birthYear,
      focus: 'balanced',
      age: -1,
      stats: { health: r1(health), happy: r1(happy), know: r1(know), social: r1(social) },
      family: {
        wealth: Math.round(famWealth),
        tier: tier.label,
        tierDesc: tier.desc,
        urban: urban,
        parentEdu: r1(parentEdu),
        fatherJob: useChina ? rng.pick(CHINA.parentJobs.father) : rng.pick(['农民', '工人', '小商贩', '司机', '教师', '职员', '公务员', '工程师', '医生', '个体户']),
        motherJob: useChina ? rng.pick(CHINA.parentJobs.mother) : rng.pick(['务农', '家务', '工人', '小商贩', '教师', '护士', '职员', '个体户']),
        siblings: 0
      },
      wealth: 0,
      income: 0,
      job: null,
      retired: false,
      flags: { inSchool: false, eduStage: 0, droppedOut: false, married: false, kids: 0, migrated: 0, aiSkill: false, interest: '', asylum: false, healthCheck: false, ownsHouse: false, business: false, debt: 0, hukou: useChina ? (urban ? '城镇' : '农村') : '' },
      eduLevel: '未上学',
      spouse: null,
      marriedAge: null,
      milestones: [],
      notes: [],
      causedBy: null,
      deceased: false,
      deathAge: null,
      history: [],
      seen: {},
      peers: [],
      alive: true,
      _doneChoices: {},
      _pending: null
    };
    if (useChina) {
      // 城市与居住地类型（一线/省会/地级市/县城/乡镇农村）
      var cityList = province.cities || [province.name];
      var placeType, cityName;
      if (!urban) { placeType = rng.chance(0.62) ? '乡镇/农村' : '县城'; cityName = rng.pick(cityList); }
      else if (province.tier === 1) {
        var pr = rng.next();
        placeType = pr < 0.16 ? '一线城市' : (pr < 0.48 ? '省会/新一线' : (pr < 0.82 ? '地级市' : '县城'));
        cityName = cityList[0];
      } else {
        var pr2 = rng.next();
        placeType = pr2 < 0.2 ? '省会/新一线' : (pr2 < 0.55 ? '地级市' : '县城');
        if (placeType === '省会/新一线' || cityList.length === 1) cityName = cityList[0];
        else if (placeType === '县城') cityName = cityList[cityList.length - 1 - rng.int(0, Math.min(1, cityList.length - 2))];
        else if (cityList.length > 2) cityName = rng.pick(cityList.slice(1, cityList.length - 1));
        else cityName = cityList[1];
      }
      life.city = cityName;
      life.placeType = placeType;
      life.region2 = province.region2 || '东部';
      life.cityList = cityList;
      // 独生子女政策：1980-2011 年出生，城镇多为独生子女
      var onlyProb;
      if (birthYear >= 1980 && birthYear <= 2011) onlyProb = urban ? 0.78 : 0.32;
      else if (birthYear >= 2016) onlyProb = 0.35;
      else onlyProb = 0.5;
      life.family.onlyChild = rng.chance(onlyProb);
      if (!life.family.onlyChild) {
        var sibN = urban ? rng.int(1, 2) : rng.int(1, 3);
        var olderN = rng.int(0, sibN);
        var labels = ['哥哥', '姐姐', '弟弟', '妹妹'];
        life.family.sibList = [];
        var oi, li;
        for (oi = 0; oi < olderN; oi++) life.family.sibList.push(rng.pick(['哥哥', '姐姐']));
        for (li = olderN; li < sibN; li++) life.family.sibList.push(rng.pick(['弟弟', '妹妹']));
        life.family.siblings = life.family.sibList.length;
        life.stats.social = clamp(life.stats.social + 3, 0, 100);
      } else {
        life.family.sibList = [];
      }
      if (birthYear <= 2005 && urban === 0 && rng.chance(0.28)) life.flags.leftBehind = true;
    }
    createPeers(life);
    return life;
  }

  var PEER_PLACES = null;
  function createPeers(life) {
    var rng = life.rng;
    var list = [];
    var used = {};
    for (var i = 0; i < 4; i++) {
      var g = rng.chance(0.5) ? 'm' : 'f';
      var peerCountry, peerName;
      if (life.world === 'china' && CHINA) {
        var prov = pickProvince(rng);
        var guardP = 0;
        while (used[prov.name] && guardP++ < 30) prov = pickProvince(rng);
        used[prov.name] = 1;
        peerName = makeChinaName(rng, g, life.birthYear);
        peerCountry = {
          code: 'CN-' + prov.name, name: prov.name, flag: '🇨🇳', region: 'cn', pop: prov.pop, birth: prov.birth,
          life: prov.life, infant: 4.9, gdp: prov.gdp, urban: prov.urban, edu: 8.0, fert: 1.0, conflict: 0, traits: 'os', cn: true
        };
      } else {
        var c = pickCountry(rng, 'birth');
        var guard = 0;
        while (used[c.code] && guard++ < 30) c = pickCountry(rng, 'birth');
        used[c.code] = 1;
        peerCountry = c;
        peerName = makeName(rng, c.region, g);
      }
      list.push({
        name: peerName,
        gender: g,
        country: peerCountry,
        cn: life.world === 'china',
        simAge: 0, alive: true, deathAge: null, cause: null,
        status: '新生',
        income: 0, happy: clamp(50 + rng.normal() * 14, 10, 90),
        _rngSeed: rng.int(1, 1e9)
      });
    }
    life.peers = list;
  }

  /* ---------- 死亡概率与死因 ---------- */
  function deathProbability(life) {
    var c = life.country, age = life.age, h = life.stats.health;
    var hf = clamp(1.35 - h / 125, 0.55, 1.5);
    var protect = 1;
    if (life.wealth > c.gdp * 4) protect -= 0.15;
    if (life.wealth > c.gdp * 30) protect -= 0.1;
    if (life.flags.healthCheck) protect -= 0.05;
    var q;
    if (age < 1) {
      q = (c.infant / 1000) * hf * protect * 0.78;
    } else if (age < 5) {
      q = (c.infant / 1000) * 0.16 * hf * protect;
    } else if (age < 15) {
      q = 0.0006 * (1 + (78 - c.life) / 70) * hf;
    } else {
      var L = c.life + (h - 50) * 0.1;
      var b = 0.09;
      var a = 0.32 * b / (Math.exp(b * L) - 1);
      q = a * Math.exp(b * age) * hf * protect;
      if (age < 30) q = Math.max(q, 0.00035);
      if (age > 100) q = Math.max(q, 0.5);
    }
    return clamp(q, 0, 0.85);
  }

  function pickCause(life) {
    var c = life.country, age = life.age, rng = life.rng, t = c.traits || '';
    if (life.world === 'china') {
      var poolCn;
      if (age < 1) poolCn = ['早产与新生儿并发症', '先天性疾病', '肺炎'];
      else if (age < 5) poolCn = ['意外', '肺炎', '白血病'];
      else if (age < 35) poolCn = ['交通事故', '意外', '恶性肿瘤', '心脏病'];
      else if (age < 60) poolCn = ['癌症', '心脏病', '中风', '肝癌', '交通事故'];
      else poolCn = ['心脏病', '癌症', '中风', '肺炎', '器官衰竭', '衰老'];
      return rng.pick(poolCn);
    }
    var pool;
    if (age < 1) pool = ['早产与新生儿并发症', '肺炎', '腹泻', '疟疾', '先天性疾病'];
    else if (age < 5) pool = ['肺炎', '腹泻', '疟疾', '营养不良', '意外'];
    else if (age < 15) pool = ['意外', '白血病', '肺炎', '溺水', '疟疾'];
    else if (age < 35) pool = ['交通事故', '意外', '恶性肿瘤', '心脏病', '肺炎'];
    else if (age < 60) pool = ['心脏病', '癌症', '中风', '肝病', '交通事故', '糖尿病并发症'];
    else pool = ['心脏病', '心脏病', '癌症', '癌症', '癌症', '中风', '中风', '肺炎', '器官衰竭', '衰老'];
    if ((age < 5 || age < 15) && c.infant > 30 && rng.chance(0.35)) return '疟疾';
    if (c.conflict > 0.45 && age >= 15 && age < 55 && rng.chance(0.18)) return '武装冲突';
    return rng.pick(pool);
  }

  function causeLabel(cause) { return cause; }

  /* ---------- 职业（中国人生） ---------- */
  var CN_JOBS = [
    // 高学历 / 专业
    { name: '公务员', mult: 1.05, formal: true, tag: 'gov' },
    { name: '选调生', mult: 1.1, formal: true, tag: 'gov' },
    { name: '事业编教师', mult: 1.02, formal: true, tag: 'edu' },
    { name: '高校教师', mult: 1.35, formal: true, tag: 'edu' },
    { name: '中学教师', mult: 1.02, formal: true, tag: 'edu' },
    { name: '小学教师', mult: 0.95, formal: true, tag: 'edu' },
    { name: '幼师', mult: 0.78, formal: true, tag: 'edu' },
    { name: '医生', mult: 1.85, formal: true, tag: 'health' },
    { name: '护士', mult: 0.92, formal: true, tag: 'health' },
    { name: '药师', mult: 1.0, formal: true, tag: 'health' },
    { name: '律师', mult: 1.7, formal: true, tag: 'law' },
    { name: '科研人员', mult: 1.3, formal: true, tag: 'edu' },
    { name: '工程师', mult: 1.65, formal: true, tag: 'office' },
    { name: '建筑设计师', mult: 1.45, formal: true, tag: 'office' },
    { name: '注册会计师', mult: 1.55, formal: true, tag: 'office' },
    { name: '银行职员', mult: 1.15, formal: true, tag: 'office' },
    { name: '金融分析师', mult: 1.6, formal: true, tag: 'office' },
    { name: '国企职工', mult: 1.02, formal: true, tag: 'state' },
    { name: '电网/铁路职工', mult: 1.1, formal: true, tag: 'state' },
    { name: '大厂研发', mult: 2.15, formal: true, tag: 'tech' },
    { name: '大厂产品经理', mult: 1.95, formal: true, tag: 'tech' },
    { name: '大厂运营', mult: 1.6, formal: true, tag: 'tech' },
    { name: '程序员', mult: 1.55, formal: true, tag: 'tech' },
    { name: '测试/运维', mult: 1.25, formal: true, tag: 'tech' },
    { name: '数据分析师', mult: 1.35, formal: true, tag: 'tech' },
    { name: '公司职员', mult: 1.15, formal: true, tag: 'office' },
    { name: '会计', mult: 1.05, formal: true, tag: 'office' },
    { name: 'HR', mult: 1.0, formal: true, tag: 'office' },
    { name: '销售', mult: 1.1, formal: true, tag: 'sales' },
    { name: '房产中介', mult: 1.0, formal: false, tag: 'sales' },
    { name: '保险销售', mult: 0.9, formal: false, tag: 'sales' },
    { name: '客服', mult: 0.72, formal: true, tag: 'service' },
    { name: '设计师', mult: 1.1, formal: true, tag: 'creative' },
    { name: '新媒体编辑', mult: 0.95, formal: true, tag: 'creative' },
    { name: '翻译', mult: 1.0, formal: false, tag: 'creative' },
    { name: '社区工作者/网格员', mult: 0.82, formal: true, tag: 'gov' },
    { name: '警察', mult: 1.08, formal: true, tag: 'gov' },
    { name: '消防员', mult: 0.95, formal: true, tag: 'gov' },
    // 技能 / 服务业
    { name: '电工/焊工', mult: 1.0, formal: true, tag: 'factory' },
    { name: '汽修技师', mult: 0.95, formal: false, tag: 'factory' },
    { name: '装修工', mult: 0.9, formal: false, tag: 'factory' },
    { name: '厨师', mult: 0.88, formal: false, tag: 'service' },
    { name: '美发师', mult: 0.85, formal: false, tag: 'service' },
    { name: '健身教练', mult: 0.95, formal: false, tag: 'service' },
    { name: '导游', mult: 0.85, formal: false, tag: 'service' },
    { name: '酒店服务', mult: 0.72, formal: true, tag: 'service' },
    { name: '餐厅服务员', mult: 0.62, formal: false, tag: 'service' },
    { name: '奶茶店员', mult: 0.6, formal: false, tag: 'service' },
    { name: '咖啡师', mult: 0.78, formal: false, tag: 'service' },
    { name: '快递员', mult: 0.78, formal: false, tag: 'rider' },
    { name: '外卖骑手', mult: 0.8, formal: false, tag: 'rider' },
    { name: '网约车司机', mult: 0.82, formal: false, tag: 'rider' },
    { name: '货车司机', mult: 0.9, formal: false, tag: 'rider' },
    { name: '代驾', mult: 0.72, formal: false, tag: 'rider' },
    { name: '驿站/小店店主', mult: 0.95, formal: false, tag: 'shop' },
    { name: '个体摊贩', mult: 0.7, formal: false, tag: 'shop' },
    { name: '直播主播', mult: 0.95, formal: false, tag: 'creative' },
    { name: '自媒体创作者', mult: 0.85, formal: false, tag: 'creative' },
    { name: '摄影师', mult: 0.9, formal: false, tag: 'creative' },
    { name: '保安', mult: 0.62, formal: true, tag: 'service' },
    { name: '保洁员', mult: 0.55, formal: false, tag: 'service' },
    { name: '家政/月嫂', mult: 0.85, formal: false, tag: 'care' },
    { name: '护工/养老护理', mult: 0.72, formal: false, tag: 'care' },
    { name: '育儿嫂', mult: 0.8, formal: false, tag: 'care' },
    { name: '工厂技工', mult: 0.85, formal: true, tag: 'factory' },
    { name: '工厂普工', mult: 0.58, formal: false, tag: 'factory' },
    { name: '质检/仓管', mult: 0.7, formal: true, tag: 'factory' },
    { name: '建筑工人', mult: 0.65, formal: false, tag: 'factory' },
    { name: '装修小工', mult: 0.7, formal: false, tag: 'factory' },
    { name: '搬运工', mult: 0.55, formal: false, tag: 'factory' },
    { name: '务农', mult: 0.35, formal: false, tag: 'farm' },
    { name: '养殖户', mult: 0.55, formal: false, tag: 'farm' },
    { name: '农机/农技员', mult: 0.7, formal: false, tag: 'farm' },
    { name: '农家乐老板', mult: 0.78, formal: false, tag: 'shop' },
    { name: '村务协理员', mult: 0.55, formal: false, tag: 'gov' },
    { name: '护林员/渔民', mult: 0.5, formal: false, tag: 'farm' }
  ];
  function findJob(arr, name) { for (var i = 0; i < arr.length; i++) if (arr[i].name === name) return arr[i]; return null; }
  function setJobByName(life, name) {
    var j = findJob(CN_JOBS, name);
    if (j) life.job = { name: j.name, mult: j.mult, formal: j.formal, tag: j.tag };
    else life.job = { name: name, mult: 1.0, formal: true, tag: 'office' };
    trackJob(life);
  }
  function trackJob(life) {
    if (!life.job) return;
    var nm = life.job.name;
    if (!life.jobHistory) life.jobHistory = [];
    if (life._lastJobName !== nm) {
      life._lastJobName = nm;
      life.jobHistory.push({ age: Math.max(0, life.age), name: nm });
      if (life.job.tag === 'gov' || life.job.tag === 'state' || life.job.tag === 'edu' || life.job.tag === 'health') life.flags.publicJob = true;
      if (life.job.tag === 'tech' && life.job.mult >= 1.8) life.flags.bigTech = true;
      if (life.job.formal) life.flags.formalJob = true;
    }
  }

  /* ---------- 收入 ---------- */
  function computeIncome(life) {
    trackJob(life);
    var c = life.country, age = life.age, gdp = baseGdp(life);
    if (life.deceased) return 0;
    if (life.retired) {
      var pension = life.flags.formalJob ? life.lastIncome * (life.world === 'china' ? (life.flags.publicJob ? 0.52 : 0.36) : (c.gdp > 12000 ? 0.55 : 0.28)) : gdp * (life.world === 'china' ? 0.1 : 0.12);
      return Math.max(0, Math.round(pension * eraIncomeFactor(life)));
    }
    if (life.flags.inSchool && age < 22) return 0;
    if (!life.job) return 0;
    var base = gdp * life.job.mult * eraIncomeFactor(life);
    var ageCurve = age < 25 ? 0.62 : (age < 45 ? 1.0 : (age < 60 ? 1.12 : 0.95));
    var genderPenalty = life.gender === 'f' && (c.region === 'sa' || c.region === 'pk' || c.region === 'af' || c.region === 'me') ? 0.78 : (life.gender === 'f' ? 0.93 : 1);
    var skill = 0.55 + life.stats.know / 130;
    var aiBonus = life.flags.aiSkill ? 1.12 : (age >= 30 && life.birthYear + age >= 2030 ? 0.92 : 1);
    var migBonus = life.flags.migrated ? 1.35 : 1;
    var extra = (life.incomeBoost || 1) * (life.incomeFactor || 1);
    if (life.focus === 'money' && !life.retired) extra *= 1.1;
    if (life.focus === 'family' && !life.retired) extra *= 0.97;
    if (life.focus === 'study' && age >= 22 && !life.retired) extra *= 1.05;
    if (life.world === 'china' && life.gender === 'f') genderPenalty *= 0.86;
    var val = base * ageCurve * genderPenalty * skill * aiBonus * migBonus * extra;
    if (life.job.mult < 0.7) val *= 0.75; // 非正式部门收入偏低
    return Math.max(0, Math.round(val));
  }

  function updateEconomy(life) {
    var c = life.country, age = life.age, gdp = baseGdp(life);
    if (age >= 18 && !life.retired) {
      if (!life.job && life.flags.inSchool) {
        life.income = 0;
      } else if (!life.job) {
        life.job = chooseJob(life);
      }
    }
    if (age >= 15 && !life.flags.inSchool && !life.job) life.job = chooseJob(life);
    if (age >= 66 && !life.retired && life.job) { life.retired = true; life.lastIncome = life.income; }
    life.income = computeIncome(life);
    life.lastIncome = life.income;
    // 支出与储蓄
    if (age >= 18) {
      var kids = life.flags.kids || 0;
      var saving;
      if (life.retired) {
        var living = gdp * ((life.world === 'china' ? 0.2 : 0.45) + kids * 0.05) * (life.flags.ownedHouse ? 0.82 : 1);
        saving = life.income - living;
      } else if (life.income > 0) {
        var costRate = 0.76 + kids * 0.055 - life.stats.know / 500;
        costRate = clamp(costRate, 0.5, 0.95);
        saving = life.income * (1 - costRate);
      } else if (age >= 22) {
        saving = -gdp * 0.05;
      } else {
        saving = 0; // 在校学生由家庭负担
      }
      if (life.flags.debt > 0) saving -= life.income * 0.08;
      life.wealth += saving;
      if (life.world === 'china' && age >= 58 && life.wealth < -gdp * 0.5) life.wealth = -gdp * 0.5;
    }
  }

  function chooseJob(life) {
    if (life.world === 'china') {
      var ed = life.eduLevel, kk = life.stats.know, rngJ = life.rng;
      var pickPool = function (names) {
        var n = rngJ.pick(names);
        var jj = findJob(CN_JOBS, n);
        if (!jj) { jj = { name: n, mult: 1.0, formal: true, tag: 'office' }; CN_JOBS.push(jj); }
        return jj;
      };
      if (ed === '博士' || ed === '硕士' || (ed === '大学' && kk > 72)) {
        return pickPool(['高校教师', '科研人员', '医生', '工程师', '大厂研发', '律师', '金融分析师', '选调生', '会计师']);
      }
      if (ed === '大学') {
        var poolU = ['公司职员', '事业编教师', '中学教师', '国企职工', '程序员', '大厂运营', '测试/运维', '会计', '银行职员', '销售', '新媒体编辑', '设计师', '房产中介', '社区工作者/网格员', '公务员', '数据分析师', 'HR'];
        if (kk > 60) poolU = ['工程师', '律师', '医生', '大厂研发', '大厂产品经理', '选调生', '金融分析师', '高校教师'];
        return pickPool(poolU);
      }
      if (ed === '大专') {
        return pickPool(['护士', '幼师', '电工/焊工', '汽修技师', '会计', '社区工作者/网格员', '公司职员', '销售', '客服', '电商运营'.replace('电商运营', '新媒体编辑'), '监理员'.replace('监理员', '质检/仓管'), '健身教练', '咖啡师', '导游', '酒店服务', '银行职员']);
      }
      if (ed === '职校' || ed === '高中') {
        var poolV = ['工厂技工', '外卖骑手', '快递员', '网约车司机', '货车司机', '餐厅服务员', '厨师', '美发师', '汽修技师', '装修工', '保安', '质检/仓管', '驿站/小店店主', '直播主播', '茶饮店员'.replace('茶饮店员', '奶茶店员'), '电工/焊工'];
        if (kk > 58) poolV = ['工厂技工', '电工/焊工', '质检/仓管', '网约车司机', '社区工作者/网格员', '销售', '客服', '新媒体编辑', '健身教练'];
        return pickPool(poolV);
      }
      if (ed === '初中' || ed === '小学' || ed === '未上学') {
        var poolL = ['建筑工人', '工厂普工', '务农', '养殖户', '保洁员', '保安', '家政/月嫂', '搬运工', '外卖骑手', '快递员', '装修小工', '个体摊贩', '护工/养老护理'];
        if (life.province && life.province.region2 === '东北部') poolL = ['工厂普工', '工厂技工', '保安', '保洁员', '外卖骑手', '网约车司机', '务农', '个体摊贩'];
        if (life.province && life.province.region2 === '西部') poolL = ['建筑工人', '务农', '养殖户', '工厂普工', '外卖骑手', '快递员', '农家乐老板', '护林员/渔民'];
        return pickPool(poolL);
      }
    }
    if (life.flags.droppedOut || life.eduLevel === '未上学' || life.eduLevel === '小学') {
      return life.rng.chance(life.country.gdp > 3000 ? 0.3 : 0.55)
        ? { name: '务农/零工', mult: 0.32, formal: false }
        : { name: '普工', mult: 0.5, formal: false };
    }
    var k = life.stats.know;
    var edu = life.eduLevel;
    if (edu === '博士' || edu === '硕士' || (edu === '大学' && k > 68)) {
      return life.rng.pick([
        { name: '工程师', mult: 2.1, formal: true }, { name: '医生', mult: 2.3, formal: true },
        { name: '律师', mult: 2.2, formal: true }, { name: '大学教师', mult: 1.6, formal: true },
        { name: '研究员', mult: 1.8, formal: true }
      ]);
    }
    if (edu === '大学') return life.rng.pick([{ name: '公司职员', mult: 1.35, formal: true }, { name: '教师', mult: 1.2, formal: true }, { name: '公务员', mult: 1.15, formal: true }, { name: '销售', mult: 1.25, formal: true }]);
    if (edu === '高中' || edu === '职校') {
      if (k > 55) return life.rng.pick([{ name: '公司职员', mult: 1.15, formal: true }, { name: '技术工人', mult: 1.0, formal: true }, { name: '护士', mult: 1.05, formal: true }]);
      return life.rng.pick([{ name: '技术工人', mult: 0.85, formal: true }, { name: '服务业人员', mult: 0.65, formal: false }, { name: '司机', mult: 0.72, formal: false }, { name: '店员', mult: 0.6, formal: false }]);
    }
    if (edu === '初中') return life.rng.pick([{ name: '服务员', mult: 0.5, formal: false }, { name: '建筑工人', mult: 0.58, formal: false }, { name: '摊贩', mult: 0.45, formal: false }]);
    return { name: '务农/零工', mult: 0.32, formal: false };
  }

  /* ---------- 每年状态漂移 ---------- */
  var IDEAL = { '未上学': 0, '小学': 6, '初中': 9, '职校': 12, '高中': 12, '大学': 16, '硕士': 19, '博士': 22 };

  function yearDrift(life) {
    var age = life.age, st = life.stats, c = life.country, gdp = baseGdp(life);
    var focus = life.focus || 'balanced';
    var hDelta;
    if (age < 6) hDelta = 0.4;
    else if (age < 19) hDelta = 0.15;
    else if (age < 35) hDelta = -0.12;
    else if (age < 55) hDelta = -0.45;
    else hDelta = -0.8 - (age - 55) * 0.045;
    if ((c.traits.indexOf('o') >= 0) && age >= 30) hDelta -= 0.12;
    if (life.income > gdp * 1.4) hDelta += 0.25;
    if (life.flags.healthCheck) hDelta += 0.18;
    if (life.wealth < 0 && age >= 18) hDelta -= 0.4;
    if (life.flags.asylum) hDelta -= 0.3;
    if (age >= 6 && focus === 'health') hDelta += 0.75;
    if (focus === 'money' && age >= 22) hDelta -= 0.3;
    if (life.flags.bigTech && age >= 25) hDelta -= 0.5;
    if (life.flags.chronic) hDelta -= 0.18;
    if (life.world === 'china' && life.job && life.focus == null) hDelta -= 0;
    if (life.world === 'china' && life.job && age >= 20 && age < 65) {
      var tg = life.job.tag;
      if (tg === 'rider') hDelta -= 0.35;
      if (tg === 'factory' || tg === 'farm') hDelta -= 0.22;
      if (tg === 'tech' && age >= 28) hDelta -= 0.25;
      if (tg === 'health' || tg === 'care') hDelta -= 0.15;
      if (tg === 'gov' || tg === 'state' || tg === 'edu') hDelta += 0.1;
      if (tg === 'office' && life.focus === 'health') hDelta += 0.2;
    }
    st.health = clamp(st.health + hDelta + r1(life.rng.normal() * 1.5), 3, 100);

    var target = 45 + st.social * 0.18 + st.health * 0.12 + (life.wealth > 0 ? Math.min(18, Math.log(1 + life.wealth / Math.max(300, gdp)) * 5) : -6) - (life.flags.debt > 0 ? 4 : 0);
    if (life.retired) target -= 2;
    st.happy = clamp(st.happy + (target - st.happy) * 0.08 + life.rng.normal() * 2.8, 2, 100);

    if (life.flags.inSchool) st.know = clamp(st.know + 1.3 + (c.edu > 8 ? 0.5 : 0) + life.rng.normal() * 0.4, 0, 100);
    else if (age > 30) st.know = clamp(st.know + (life.flags.aiSkill ? 0.35 : 0.1), 0, 100);
    if (age >= 6 && focus === 'study') st.know = clamp(st.know + 0.7, 0, 100);

    var sDelta = 0;
    if (age < 18) sDelta = life.flags.inSchool ? 0.2 : -0.2;
    else if (age < 55) sDelta = life.flags.migrated ? -0.4 : 0.1;
    else sDelta = -0.35;
    if (age >= 6 && focus === 'social') { sDelta += 0.8; st.happy = clamp(st.happy + 1.2, 0, 100); }
    if (age >= 6 && focus === 'family') { sDelta += 0.7; st.happy = clamp(st.happy + 1.0, 0, 100); }
    if (focus === 'money' && age >= 22) sDelta -= 0.15;
    st.social = clamp(st.social + sDelta + life.rng.normal() * 1.4, 2, 100);

    if (life.flags.debt > 0) life.flags.debt = Math.max(0, life.flags.debt * 1.04 - Math.max(0, life.income * 0.22));
  }

  /* ---------- 重大抉择 ---------- */
  function addStat(life, k, v) { life.stats[k] = clamp(life.stats[k] + v, 0, 100); }
  function milestone(life, text) { life.milestones.push({ age: life.age, text: text }); }

  var DECISIONS = [
    {
      id: 'toddler', min: 2, max: 2, once: true,
      text: function (l) { return '你已经两岁了。午后的院子里，大孩子们在追逐打闹，妈妈在不远处择菜。你想做什么？'; },
      options: [
        { label: '盯着大孩子们看好一阵子', run: function (l) { addStat(l, 'know', 3); addStat(l, 'social', 2); return { text: '你安静地看了很久，把每个人的动作记在心里。大人说，这是个好奇心旺盛的孩子。', tone: 'good' }; } },
        { label: '跌跌撞撞追上去', run: function (l) { addStat(l, 'social', 4); addStat(l, 'health', 2); return { text: '你摔了两跤，又笑着爬起来。院子里从此多了个跟屁虫。', tone: 'good' }; } },
        { label: '黏在妈妈身边', run: function (l) { addStat(l, 'happy', 3); addStat(l, 'social', 1); return { text: '你靠着妈妈的膝盖打了个盹。那一刻世界很小，也很安全。', tone: 'good' }; } }
      ]
    },
    {
      id: 'interest', min: 6, max: 6, once: true,
      cond: function (l) { return l.world !== 'china'; },
      text: function (l) { return '六岁这年，你开始有了自己真正喜欢的东西。选一样，往后的日子它会陪你很久。'; },
      options: [
        { label: '读书、认字', run: function (l) { l.flags.interest = '读书'; addStat(l, 'know', 6); addStat(l, 'happy', 2); return { text: '你迷上了书里的世界，字还没认全，就一本本地翻。', tone: 'good' }; } },
        { label: function (l) { return l.country.region === 'sa' || l.country.region === 'pk' ? '踢球、跑跳' : '运动、跑跳'; }, run: function (l) { l.flags.interest = '运动'; addStat(l, 'health', 6); addStat(l, 'happy', 3); return { text: '你在尘土飞扬的空地上奔跑，身体一天比一天结实。', tone: 'good' }; } },
        { label: '和伙伴们玩在一起', run: function (l) { l.flags.interest = '朋友'; addStat(l, 'social', 6); addStat(l, 'happy', 3); return { text: '你成了巷子里最会想办法的人，身边总围着一群孩子。', tone: 'good' }; } },
        { label: '帮家里干活', run: function (l) { l.flags.interest = '家务'; addStat(l, 'know', 2); addStat(l, 'social', 2); addStat(l, 'happy', 1); l.family.savings = 1; return { text: '你学会了做饭、挑水、照看更小的孩子。这份早熟，会跟着你很多年。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'school_cross', min: 12, max: 12, once: true,
      cond: function (l) { return l.world !== 'china' && l.flags.inSchool && (l.country.edu < 9 || l.family.tier === '贫困' || l.family.tier === '温饱'); },
      text: function (l) { return '读完小学，家里坐下来商量你的去留。' + (l.family.tier === '贫困' ? '学费是一笔不小的开支。' : '镇上的中学离家很远。'); },
      options: [
        { label: '继续读中学', run: function (l) {
          if (l.stats.know < 22 && l.rng.chance(0.45)) {
            l.flags.inSchool = false; l.flags.droppedOut = true; l.eduLevel = '小学';
            return { text: '你走了很远的路上学，但功课很快跟不上了。半年后，你还是回到了家里。', tone: 'bad' };
          }
          addStat(l, 'know', 4);
          return { text: '你背着行李走进了镇上的中学。课本比小学难，但你想试试。', tone: 'good' };
        } },
        { label: '辍学去打工', run: function (l) { l.flags.inSchool = false; l.flags.droppedOut = true; l.eduLevel = '小学'; addStat(l, 'social', 2); return { text: '你跟着大人去了工地和集市，一天下来手上全是茧。', tone: 'neutral' }; } },
        { label: '半工半读', run: function (l) { addStat(l, 'know', 2); addStat(l, 'health', -2); return { text: '你白天帮工、晚上补课，常常在课堂上睡着，但没落下学业。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'teen_love', min: 15, max: 16, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.married; },
      text: function (l) {
        return l.country.fert > 2.6 && l.country.edu < 7 && l.family.tier !== '富裕'
          ? '十五岁左右，村里已经有人开始谈婚论嫁。也有一个同龄人，总在放学路上等你。'
          : '青春期的某个傍晚，你收到了一张塞在书本里的纸条。';
      },
      options: [
        { label: '投入这段感情', run: function (l) { addStat(l, 'happy', 6); addStat(l, 'social', 3); addStat(l, 'know', -2); l.flags.earlyLove = true; return { text: '你们一起走过很多条回家的路。那是少年时最亮的一段日子。', tone: 'good' }; } },
        { label: '把心思放在学业上', run: function (l) { addStat(l, 'know', 5); addStat(l, 'happy', -1); return { text: '你把纸条夹进课本，抬头继续做题。远方比眼前的心动更重要。', tone: 'good' }; } },
        { label: '听从家里安排早早结婚', cond: function (l) { return l.country.fert > 2.3 && l.country.edu < 8; }, run: function (l) { l.flags.married = true; l.marriedAge = l.age; l.spouse = makeName(l.rng, l.country.region, l.gender === 'm' ? 'f' : 'm'); l.flags.inSchool = false; l.eduLevel = '小学'; addStat(l, 'social', 3); addStat(l, 'happy', 2); return { text: '十五岁的你成了家，同龄人还在教室里。日子从此换了一种走法。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'after_school', min: 18, max: 18, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.married; },
      text: function (l) {
        if (!l.flags.inSchool) return '十八岁了。你已经干了几年活，手上有了一点积蓄。下一步怎么走？';
        return '十八岁，学业到了尽头，或者说是又一个开始。';
      },
      options: [
        { label: '考大学', cond: function (l) { return l.flags.inSchool && l.eduLevel !== '小学' && l.eduLevel !== '未上学'; }, run: function (l) {
          var exam = l.stats.know + l.family.urban * 5 + l.rng.normal() * 10;
          var line = l.country.edu > 9 ? 42 : 36;
          if (exam >= line) { l.eduLevel = '大学'; l.flags.inSchool = true; l.flags.uni = true; addStat(l, 'know', 6); milestone(l, '考上了大学'); return { text: '录取通知书寄到家里那天，父亲把它看了一遍又一遍。', tone: 'good' }; }
          l.flags.inSchool = false; l.eduLevel = '高中'; milestone(l, '没能考上大学'); return { text: '分数差了一点。你把书本收进箱子，开始找工作。', tone: 'bad' };
        } },
        { label: '学一门手艺', run: function (l) { if (l.eduLevel === '高中' || l.eduLevel === '初中') l.eduLevel = '职校'; l.flags.inSchool = false; l.job = { name: '技术工人', mult: 0.92, formal: true }; addStat(l, 'know', 3); return { text: '你拜了个师傅，学修车和电路。师傅说，手上有活，饿不着。', tone: 'good' }; } },
        { label: '直接去找工作', run: function (l) { l.flags.inSchool = false; if (l.eduLevel === '未上学' || l.eduLevel === '小学') l.eduLevel = l.eduLevel; else if (l.eduLevel !== '大学' && l.eduLevel !== '硕士') l.eduLevel = l.eduLevel || '高中'; l.job = chooseJob(l); addStat(l, 'social', 2); return { text: '你穿上不太合身的新衣服，去了城里的招工处。', tone: 'neutral' }; } },
        { label: '出国打工', cond: function (l) { return l.country.gdp < 12000; }, run: function (l) { l.flags.inSchool = false; l.flags.migrated = 1; l.job = { name: '海外劳工', mult: 0.85, formal: false }; addStat(l, 'health', -3); addStat(l, 'happy', -3); milestone(l, '离开故乡去海外打工'); return { text: '你跟着同乡上了卡车、再上飞机。汇款单上的数字，是从家书寄来的牵挂。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'uni_major', min: 19, max: 19, once: true,
      cond: function (l) { return l.world !== 'china' && l.flags.uni; },
      text: function () { return '大学生活展开了。大一的期末，你开始认真考虑自己的专业方向。'; },
      options: [
        { label: '医学、工程这些硬招牌', run: function (l) { l.flags.major = '医学/工程'; addStat(l, 'know', 6); addStat(l, 'health', -2); return { text: '课业重得像山，你在实验室和图书馆之间来回跑。', tone: 'good' }; } },
        { label: '商科、管理', run: function (l) { l.flags.major = '商科'; addStat(l, 'know', 4); addStat(l, 'social', 4); return { text: '你开始学着看报表、谈合作，认识了不少同学。', tone: 'good' }; } },
        { label: '人文、艺术', run: function (l) { l.flags.major = '人文'; addStat(l, 'know', 5); addStat(l, 'happy', 4); return { text: '你读了很多书，也写了很多字。有人问你学这个能干什么，你笑了笑没说话。', tone: 'good' }; } },
        { label: '师范，早点出来工作', run: function (l) { l.flags.major = '师范'; addStat(l, 'know', 3); addStat(l, 'social', 3); return { text: '你想着毕业后能有一份稳定的工作，也能帮衬家里。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'first_career', min: 22, max: 23, once: true,
      cond: function (l) { return l.world !== 'china'; },
      text: function (l) { return l.eduLevel === '大学' || l.eduLevel === '硕士' ? '毕业季到了。摆在面前有几条路。' : '你在社会上摸爬滚打了几年，开始想给自己定个方向。'; },
      options: [
        { label: '进公司或单位，求稳', run: function (l) { l.flags.inSchool = false; l.job = chooseJob(l); l.flags.formalJob = l.job.formal; addStat(l, 'happy', 3); return { text: '你成了一名' + l.job.name + '，领到第一份正式工资的那天，请全家吃了顿好的。', tone: 'good' }; } },
        { label: '自己创业', run: function (l) {
          l.flags.inSchool = false; l.flags.business = true; l.job = { name: '个体创业者', mult: 1.2, formal: false };
          if (l.rng.chance(0.35)) { l.flags.debt = l.country.gdp * 1.6; addStat(l, 'happy', -4); return { text: '你盘下一间小铺子，没想到半年就入不敷出，背上了债。', tone: 'bad' }; }
          addStat(l, 'happy', 5); addStat(l, 'social', 4); milestone(l, '开始自己创业'); return { text: '你开了一间小店，起早贪黑，但每一分钱都是自己的。', tone: 'good' };
        } },
        { label: '继续读研深造', cond: function (l) { return l.eduLevel === '大学' || l.eduLevel === '硕士'; }, run: function (l) { l.eduLevel = '硕士'; l.flags.inSchool = true; l.flags.masters = true; addStat(l, 'know', 8); addStat(l, 'happy', -2); return { text: '你留在了校园，继续做研究。同学开始赚钱，你还在实验室里熬夜。', tone: 'good' }; } },
        { label: '考公、进体制', run: function (l) { l.flags.inSchool = false; l.job = { name: '公务员', mult: 1.1, formal: true }; l.flags.formalJob = true; addStat(l, 'happy', 4); addStat(l, 'social', 2); return { text: '你通过了考试，端着茶杯坐在了办公桌前。家里人终于放心了。', tone: 'good' }; } }
      ]
    },
    {
      id: 'migration', min: 20, max: 34, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.migrated && l.age >= 20; },
      text: function (l) { return l.country.gdp < 15000 ? '同乡有人从大城市或国外回来，说外面工资是家里的几倍。你心动了吗？' : '一份外地的工作机会摆在面前，要离开熟悉的地方吗？'; },
      options: [
        { label: '去大城市闯一闯', run: function (l) { l.flags.migrated = 1; addStat(l, 'social', -2); addStat(l, 'happy', 2); addStat(l, 'know', 2); milestone(l, '离开家乡去更大的城市'); return { text: '你拖着行李箱走进人潮。城市很大，灯很亮，没有一盏是为你留的，但机会很多。', tone: 'good' }; } },
        { label: '出国谋生', cond: function (l) { return l.country.gdp < 14000; }, run: function (l) { l.flags.migrated = 2; addStat(l, 'social', -4); addStat(l, 'happy', 1); addStat(l, 'know', 4); milestone(l, '远渡重洋去异国生活'); return { text: '你来到一个语言不通的国家，从最累的活干起。晚上视频时，你总说这里挺好的。', tone: 'neutral' }; } },
        { label: '留在故乡', run: function (l) { addStat(l, 'happy', 3); addStat(l, 'social', 3); return { text: '你选择留下来。熟悉的街道、熟悉的人，日子平淡却踏实。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'love_choice', min: 24, max: 33, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.married && !l.flags.earlyLoveMarried; },
      text: function (l) { return '身边的朋友一个个成了家。你也遇到了一个让你认真考虑的人。'; },
      options: [
        { label: '认真谈一段恋爱', run: function (l) { l.flags.loved = true; addStat(l, 'happy', 7); addStat(l, 'social', 4); return { text: '你们一起吃饭、逛街、聊未来。有个人惦记的感觉，很好。', tone: 'good' }; } },
        { label: '把心思放在事业上', run: function (l) { addStat(l, 'know', 3); l.incomeBoost = 1.1; addStat(l, 'happy', -2); return { text: '你把加班当成常态，升职通知来得比爱情早。', tone: 'neutral' }; } },
        { label: '接受家里安排的相亲', run: function (l) { l.flags.arranged = true; addStat(l, 'social', 2); addStat(l, 'happy', 1); return { text: '见面、吃饭、交换条件，一切按部就班。感情可以慢慢处。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'marriage', min: 25, max: 38, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.married && (l.flags.loved || l.flags.arranged || l.age >= 27); },
      text: function (l) { return '到了该谈婚论嫁的年纪。' + (l.flags.loved ? '那个人问你想不想一起过一辈子。' : '家里催得越来越紧。'); },
      options: [
        { label: '结婚', run: function (l) { l.flags.married = true; l.marriedAge = l.age; l.spouse = makeName(l.rng, l.country.region, l.gender === 'm' ? 'f' : 'm'); addStat(l, 'happy', 6); addStat(l, 'social', 3); milestone(l, '与' + l.spouse + '结婚'); return { text: '婚礼不大，但足够热闹。你在众人的起哄声里，牵起了' + l.spouse + '的手。', tone: 'good' }; } },
        { label: '再等等，一个人也挺好', run: function (l) { addStat(l, 'happy', 1); addStat(l, 'know', 2); return { text: '你决定不被催促推着走。一个人吃饭、旅行，也有一个人的自在。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'have_kid', min: 26, max: 40, once: false,
      cond: function (l) { return l.world !== 'china' && l.flags.married && (l.flags.kids < 3) && (l.flags.kidDecline || 0) < 2 && l.age >= (l.flags.kids === 0 ? 26 : 30 + l.flags.kids * 3); },
      text: function (l) { return l.flags.kids === 0 ? '家里人开始问：什么时候要个孩子？' : '孩子慢慢长大，家里又提起要不要再添一个。'; },
      options: [
        { label: '要一个孩子', run: function (l) { l.flags.kids++; addStat(l, 'happy', 6); addStat(l, 'social', 2); addStat(l, 'health', -2); milestone(l, '迎来第' + l.flags.kids + '个孩子'); return { text: '产房外的走廊很长。听见哭声的那一刻，你忽然觉得肩上多了一份沉甸甸的东西。', tone: 'good' }; } },
        { label: '先不要，过好眼下', run: function (l) { l.flags.kidDecline = (l.flags.kidDecline || 0) + 1; addStat(l, 'happy', 2); addStat(l, 'know', 1); return { text: '你们算了算账单，决定先把自己的日子过稳。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'house', min: 28, max: 45, once: true,
      cond: function (l) { return l.world !== 'china' && !l.flags.ownsHouse && l.flags.married; },
      text: function (l) { return '攒了几年钱，要不要买一套自己的房子？'; },
      options: [
        { label: '贷款买房', cond: function (l) { return l.wealth > l.country.gdp * 1.2; }, run: function (l) { var price = l.country.gdp * (l.country.gdp > 20000 ? 4.5 : 2.6); l.flags.debt = price * 0.7; l.flags.ownedHouse = true; l.wealth -= price * 0.3; addStat(l, 'happy', 5); milestone(l, '拥有了自己的房子'); return { text: '签完贷款合同，你成了有房的人，也成了欠银行钱的人。每月还款像定时响起的闹钟。', tone: 'neutral' }; } },
        { label: '继续租房', run: function (l) { addStat(l, 'happy', -1); addStat(l, 'know', 1); return { text: '你算了一笔账，觉得租房也不失为一种选择。', tone: 'neutral' }; } },
        { label: '回老家盖房', cond: function (l) { return l.country.urban < 75; }, run: function (l) { l.wealth -= l.country.gdp * 1.3; l.flags.ownedHouse = true; addStat(l, 'happy', 4); return { text: '老家的房子盖起来了，乡亲们都来帮忙。门口那棵老树还在。', tone: 'good' }; } }
      ]
    },
    {
      id: 'ai_wave', min: 27, max: 52, once: true,
      cond: function (l) { return l.world !== 'china' && l.age >= 27; },
      text: function (l) { return '这一年，AI 开始接手你一半的工作。同事都在讨论要不要学点新工具。'; },
      options: [
        { label: '硬着头皮学 AI 工具', run: function (l) { l.flags.aiSkill = true; addStat(l, 'know', 5); addStat(l, 'happy', 1); return { text: '你报了夜校，也向年轻同事请教。起初一头雾水，后来竟成了组里最会用工具的人。', tone: 'good' }; } },
        { label: '按老办法把活干好', run: function (l) { addStat(l, 'happy', -2); return { text: '你相信手艺和经验总有用。只是这两年，工作量悄悄变了。', tone: 'neutral' }; } },
        { label: '转行做新的行当', run: function (l) { l.job = l.rng.pick([{ name: '外卖骑手', mult: 0.62, formal: false }, { name: '内容创作者', mult: 0.95, formal: false }, { name: '护理员', mult: 0.8, formal: true }, { name: '技术顾问', mult: 1.4, formal: true }]); addStat(l, 'know', 3); return { text: '你换了条路，从头做起。这一次，你学得比年轻时还认真。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'health_choice', min: 35, max: 65, once: true,
      cond: function (l) { return l.stats.health < 66; },
      text: function (l) { return '最近总觉得身体不太对劲，夜里睡不踏实，白天没精神。'; },
      options: [
        { label: '去医院做个全面检查', run: function (l) { l.flags.healthCheck = true; l.wealth -= l.country.gdp * 0.35; addStat(l, 'health', 7); addStat(l, 'happy', 2); return { text: '检查结果有些小毛病，好在发现得早。医生叮嘱你规律作息、按时吃药。', tone: 'good' }; } },
        { label: '扛一扛就过去了', run: function (l) { addStat(l, 'health', -5); return { text: '你吞了两片止疼药，继续上班。身体这台机器，就这么带病运转着。', tone: 'bad' }; } }
      ]
    },
    {
      id: 'parent_ill', min: 35, max: 62, once: true,
      cond: function (l) { return l.age >= 35; },
      text: function (l) { return '有天深夜，你接到老家的电话：父母其中一位病倒了。'; },
      options: [
        { label: '请长假回家照顾', run: function (l) { l.incomeBoost = 0.9; addStat(l, 'social', 5); addStat(l, 'happy', -3); milestone(l, '回家照顾生病的父母'); return { text: '你在病房陪了一个月，握着那双粗糙的手，第一次觉得父母真的老了。', tone: 'neutral' }; } },
        { label: '寄钱回去，请人照看', run: function (l) { l.wealth -= l.country.gdp * 0.8; addStat(l, 'happy', -2); return { text: '你能做的只有在电话里一遍遍问“今天怎么样”，然后把钱转回去。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'career_cross', min: 38, max: 50, once: true,
      cond: function (l) { return l.world !== 'china' && !l.retired && l.job; },
      text: function (l) { return '在现在的岗位上干了十几年，忽然觉得一眼能望到头。'; },
      options: [
        { label: '接下管理岗', run: function (l) { l.job = { name: '管理者', mult: Math.max(1.6, l.job.mult * 1.25), formal: true }; addStat(l, 'happy', 2); addStat(l, 'social', 3); return { text: '你开始带团队、开会、签字。有人说你变了，你自己也说不清。', tone: 'good' }; } },
        { label: '转行从头开始', run: function (l) { l.job = l.rng.pick([{ name: '小店主', mult: 0.9, formal: false }, { name: '自由职业者', mult: 0.95, formal: false }, { name: '培训讲师', mult: 1.1, formal: true }]); addStat(l, 'happy', 3); addStat(l, 'know', 3); return { text: '你递了辞呈，去学了新东西。收入先降了一截，心里却轻快了。', tone: 'neutral' }; } },
        { label: '守着现在的工作', run: function (l) { addStat(l, 'happy', 1); return { text: '你选择稳稳当当干到退休。日子没有波澜，也没有太多意外。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'kids_edu', min: 44, max: 58, once: true,
      cond: function (l) { return l.world !== 'china' && l.flags.kids > 0; },
      text: function (l) { return '孩子快要成年了，成绩不上不下，问你以后该走哪条路。'; },
      options: [
        { label: '砸锅卖铁供孩子读大学', run: function (l) { l.wealth -= l.country.gdp * 1.2; addStat(l, 'happy', 2); addStat(l, 'social', 2); l.flags.kidEdu = '大学'; return { text: '你把存折里的钱取出来，交学费的时候手有点抖，心里却是骄傲的。', tone: 'good' }; } },
        { label: '让孩子学门手艺早点独立', run: function (l) { l.flags.kidEdu = '职校'; addStat(l, 'happy', 2); return { text: '你说，靠自己的手吃饭，不丢人。孩子点了点头。', tone: 'neutral' }; } },
        { label: '尊重孩子自己的打算', run: function (l) { addStat(l, 'social', 3); l.flags.kidEdu = '自己选'; return { text: '你第一次意识到，孩子已经长大了，有他（她）自己的路。', tone: 'good' }; } }
      ]
    },
    {
      id: 'midlife', min: 46, max: 56, once: true,
      cond: function (l) { return l.stats.health < 78; },
      text: function () { return '体检报告上出现了几个箭头。医生问你：打算怎么过接下来的十年？'; },
      options: [
        { label: '戒烟限酒，开始锻炼', run: function (l) { addStat(l, 'health', 9); addStat(l, 'happy', 4); l.flags.healthyLiving = true; return { text: '你开始早起快走，饭桌上少了酒。半年后复查，箭头消失了两个。', tone: 'good' }; } },
        { label: '忙完这阵子再说', run: function (l) { addStat(l, 'health', -4); l.wealth += l.country.gdp * 0.3; return { text: '项目一个接一个，应酬一场接一场。身体的账，先记着。', tone: 'bad' }; } }
      ]
    },
    {
      id: 'retire_choice', min: 58, max: 63, once: true,
      cond: function (l) { return l.world !== 'china' && l.job && !l.retired; },
      text: function () { return '到了可以退休的年纪。' },
      options: [
        { label: '正式退休，享清福', run: function (l) { l.retired = true; l.lastIncome = l.income; addStat(l, 'happy', 5); addStat(l, 'health', 2); milestone(l, '退休了'); return { text: '你把工牌交还回去，走出大门时，天很蓝。从明天起，时间终于是自己的了。', tone: 'good' }; } },
        { label: '再干几年', run: function (l) { addStat(l, 'happy', -1); l.flags.workLonger = true; return { text: '你说闲下来反而心慌。于是又留在了岗位上。', tone: 'neutral' }; } },
        { label: '退休后做点小生意', run: function (l) { l.retired = true; l.job = { name: '小店主', mult: 0.55, formal: false }; addStat(l, 'happy', 3); return { text: '你在家门口开了间小店，卖烟酒零食，也卖邻里间的人情。', tone: 'good' }; } }
      ]
    },
    {
      id: 'old_life', min: 68, max: 80, once: true,
      cond: function (l) { return l.world !== 'china' && !l.deceased; },
      text: function (l) { return '七十多岁的某个清晨，你坐在窗边，忽然想起来自己还从来没有为什么事认真活过。'; },
      options: [
        { label: '帮子女带孙辈', cond: function (l) { return l.flags.kids > 0; }, run: function (l) { addStat(l, 'happy', 5); addStat(l, 'social', 4); addStat(l, 'health', -2); return { text: '你接送孩子、做饭、讲故事，像是把年轻时没过够的陪伴又过了一遍。', tone: 'good' }; } },
        { label: '趁走得动，出去看看', run: function (l) { l.wealth -= Math.min(l.wealth * 0.2, l.country.gdp * 1.5); addStat(l, 'happy', 8); addStat(l, 'health', 2); milestone(l, '晚年出去旅行'); return { text: '你背着包出了趟远门。车窗外风景一闪而过，你一点也不着急。', tone: 'good' }; } },
        { label: '安安静静过日子', run: function (l) { addStat(l, 'happy', 3); addStat(l, 'health', 1); return { text: '你养了花草，每天晒太阳、听收音机。日子慢下来，像一条平静的河。', tone: 'good' }; } }
      ]
    },
    {
      id: 'asylum', min: 18, max: 55, once: true,
      cond: function (l) { return l.country.conflict >= 0.45 && l.age >= 18; },
      text: function () { return '战火逼近了你所在的城市。夜里能听见远处的爆炸声，街上的店铺都关了门。'; },
      options: [
        { label: '带着家人逃难', run: function (l) { l.flags.asylum = true; l.flags.migrated = 2; l.wealth = l.wealth * 0.3; addStat(l, 'health', -8); addStat(l, 'happy', -8); addStat(l, 'social', -5); milestone(l, '带着家人逃离战火'); return { text: '你只带得动一个小包。回头看了一眼，房子在夜色里越来越小。', tone: 'bad' }; } },
        { label: '留下来，守着家', run: function (l) { addStat(l, 'happy', -6); addStat(l, 'health', -4); l.flags.stayedInWar = true; return { text: '你说，这是祖辈传下来的家，总得有人守着。', tone: 'neutral' }; } }
      ]
    }
  ];


  /* ---------- 中国人生 · 重大抉择 ---------- */
  function setGaokao(l, tier) {
    l.flags.eduTier = tier;
    if (tier === '985' || tier === '211' || tier === '一本' || tier === '二本') {
      l.eduLevel = '大学'; l.flags.uni = true; l.flags.inSchool = true; l.flags.college3yr = false;
    } else if (tier === '大专') {
      l.eduLevel = '大专'; l.flags.uni = true; l.flags.inSchool = true; l.flags.college3yr = true;
    } else if (tier === '落榜') {
      l.eduLevel = '高中'; l.flags.inSchool = false; l.flags.gaokaoFail = true;
    } else {
      l.eduLevel = '高中'; l.flags.inSchool = false;
    }
  }
  function provinceGk(l) { return l.province ? l.province.gk : 1; }
  function chinaDecisionsAdd() {
    return [
      {
        id: 'c_kindergarten', min: 4, max: 4, once: true,
        cond: function (l) { return l.world === 'china'; },
        text: function (l) {
          return l.family.urban
            ? '到了上幼儿园的年纪。小区门口有公办园，也有收费不菲的双语园。'
            : '村里没有像样的幼儿园，镇上的园要坐二十分钟三轮车。';
        },
        options: [
          { label: '上家门口的公办园', run: function (l) { addStat(l, 'social', 3); addStat(l, 'know', 1); return { text: '你背上小书包，学会了排队、唱歌和午睡。妈妈每天接送你。', tone: 'good' }; } },
          { label: '砸钱上最好的双语幼儿园', cond: function (l) { return l.family.tier === '小康' || l.family.tier === '中产' || l.family.tier === '富裕'; }, run: function (l) { l.family.wealth *= 0.82; addStat(l, 'know', 4); addStat(l, 'social', 1); addStat(l, 'happy', -1); return { text: '你三岁开始上外教课，书包里装着别人的“起跑线”。', tone: 'neutral' }; } },
          { label: '留在家里，由老人照看', cond: function (l) { return !l.family.urban || l.family.tier === '贫困' || l.family.tier === '温饱'; }, run: function (l) { addStat(l, 'social', 1); addStat(l, 'happy', 2); addStat(l, 'know', -1); return { text: '爷爷奶奶下地，你就在田埂上捉蚂蚱。童年没有课程表。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_school', min: 6, max: 6, once: true,
        cond: function (l) { return l.world === 'china'; },
        text: function (l) {
          return l.family.urban && (l.family.tier === '小康' || l.family.tier === '中产' || l.family.tier === '富裕')
            ? '要上小学了。重点小学要买学区房，普通小学就在家对面。'
            : '要上小学了。镇上的中心小学要走四十分钟，村里的教学点只有两间教室。';
        },
        options: [
          { label: '买学区房/交择校费读重点小学', cond: function (l) { return l.family.tier === '小康' || l.family.tier === '中产' || l.family.tier === '富裕'; }, run: function (l) { l.family.wealth *= 0.72; l.flags.keySchool = true; addStat(l, 'know', 5); return { text: '为了学区，家里掏空了积蓄。你走进了窗明几净的重点小学。', tone: 'neutral' }; } },
          { label: '上家门口的普通学校', run: function (l) { addStat(l, 'know', 1); addStat(l, 'social', 2); return { text: '你背着书包走进普通学校，同学都住在附近几条街。', tone: 'neutral' }; } },
          { label: '去镇上寄宿中心小学', cond: function (l) { return !l.family.urban; }, run: function (l) { addStat(l, 'know', 2); addStat(l, 'social', -1); addStat(l, 'happy', -2); return { text: '你成了村里的“寄宿生”，周五傍晚背着书包走山路回家。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_interest', min: 7, max: 7, once: true,
        cond: function (l) { return l.world === 'china'; },
        text: function () { return '周末，爸妈（或者邻居家的家长）问你要不要上个兴趣班。'; },
        options: [
          { label: '奥数、英语补习班', cond: function (l) { return l.family.tier === '小康' || l.family.tier === '中产' || l.family.tier === '富裕'; }, run: function (l) { l.family.wealth *= 0.88; l.flags.interest = '学习'; addStat(l, 'know', 6); addStat(l, 'happy', -1); return { text: '你的周末被奥数题和单词本填满，小小年纪就学会了“内卷”这个词。', tone: 'neutral' }; } },
          { label: '钢琴、画画这些才艺', cond: function (l) { return l.family.tier === '小康' || l.family.tier === '中产' || l.family.tier === '富裕'; }, run: function (l) { l.family.wealth *= 0.85; l.flags.interest = '才艺'; addStat(l, 'know', 3); addStat(l, 'happy', 3); return { text: '你坐在琴凳上练了一遍又一遍，后来也真的喜欢上了音乐。', tone: 'good' }; } },
          { label: '足球、篮球、乒乓球', run: function (l) { l.flags.interest = '运动'; addStat(l, 'health', 6); addStat(l, 'happy', 3); return { text: '放学后你在操场上疯跑，出了一身汗。身体一天比一天结实。', tone: 'good' }; } },
          { label: '不报班，和小伙伴在楼下玩', run: function (l) { l.flags.interest = '朋友'; addStat(l, 'social', 5); addStat(l, 'happy', 4); return { text: '你们在小区、巷子或村口疯玩到天黑，直到大人喊回家吃饭。', tone: 'good' }; } },
          { label: '帮家里干活、看店', cond: function (l) { return l.family.tier === '贫困' || l.family.tier === '温饱' || !l.family.urban; }, run: function (l) { l.flags.interest = '家务'; addStat(l, 'know', 2); addStat(l, 'social', 2); return { text: '你早早学会了做饭、喂鸡、照看更小的孩子。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_zhongkao', min: 15, max: 15, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.inSchool && l.eduLevel === '高中'; },
        text: function (l) { return '中考放榜。普高和职高之间，只有一条分数线。' + (provinceGk(l) < 0.9 ? '你所在的省份，考生多、名额少。' : ''); },
        options: [
          { label: '全力冲重点高中', run: function (l) {
            var s = l.stats.know + (l.family.urban ? 4 : 0) + (l.flags.keySchool ? 6 : 0) + l.rng.normal() * 10;
            if (s >= 42) { l.flags.keyHigh = true; l.eduLevel = '高中'; l.flags.inSchool = true; addStat(l, 'know', 4); return { text: '你考上了县里（市里）最好的重点高中。父母把录取通知书给亲戚看了个遍。', tone: 'good' }; }
            l.eduLevel = '高中'; l.flags.inSchool = true; l.stats.happy = clamp(l.stats.happy - 2, 0, 100);
            return { text: '差了一点，没进重点高中。你去了普通高中，在教室里坐在后排。', tone: 'neutral' };
          } },
          { label: '求稳读普通高中', run: function (l) { l.eduLevel = '高中'; l.flags.inSchool = true; addStat(l, 'know', 1); return { text: '你按部就班进了普通高中，开始了三年早六点晚十一点的日子。', tone: 'neutral' }; } },
          { label: '读职高学门技术', run: function (l) { l.eduLevel = '职校'; l.flags.vocational = true; l.flags.inSchool = true; addStat(l, 'know', 1); addStat(l, 'health', 2); return { text: '你选了数控、汽修或护理这类职高专业。老师说，手上有活，走遍天下都不怕。', tone: 'neutral' }; } },
          { label: '不读了，跟着亲戚去打工', run: function (l) { l.eduLevel = '初中'; l.flags.droppedOut = true; l.flags.inSchool = false; addStat(l, 'social', 2); addStat(l, 'health', -2); return { text: '你拖着蛇皮袋上了南下的火车，进了电子厂或工地。同龄人还在教室里。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_gaokao', min: 18, max: 18, once: true,
        cond: function (l) { return l.world === 'china' && l.eduLevel === '高中' && !l.flags.vocational && !l.flags.droppedOut; },
        text: function (l) {
          var hard = provinceGk(l) < 0.9;
          return '六月七日，高考。' + (hard ? '你是高考大省的考生，同分不同命。' : '你走进考场，窗外蝉鸣。') + '志愿怎么填，全看这一次。';
        },
        options: [
          { label: '冲刺985/211名校', run: function (l) {
            var score = (l.stats.know * 1.1 + l.family.parentEdu * 0.5 + (l.flags.keyHigh ? 6 : 0) + (l.family.urban ? 3 : 0)) * provinceGk(l) + l.rng.normal() * 12;
            l.flags.gkScore = Math.round(score);
            if (score >= 78) { setGaokao(l, '985'); milestone(l, '考上了985名校'); return { text: '你的名字出现在红榜前排，考上了985名校。全村（全小区）都来道喜。', tone: 'good' }; }
            if (score >= 68) { setGaokao(l, '211'); milestone(l, '考上了211大学'); return { text: '虽然够不上最顶尖的几所名校，但211的录取通知书也足够让父母挺直腰杆。', tone: 'good' }; }
            if (score >= 60) { setGaokao(l, '一本'); return { text: '与名校擦肩，你被一所省内一本录取。', tone: 'neutral' }; }
            if (score >= 48) { setGaokao(l, '二本'); return { text: '冲名校失败，你落到了一所普通本科。不算差，只是有点不甘心。', tone: 'neutral' }; }
            if (score >= 36) { setGaokao(l, '大专'); return { text: '分数只够上大专。你把志愿书翻了很多遍。', tone: 'neutral' }; }
            setGaokao(l, '落榜'); return { text: '落榜了。那个夏天格外漫长，你看着同学一个个拖着行李箱离开。', tone: 'bad' };
          } },
          { label: '求稳，报省内普通本科', run: function (l) {
            var score = (l.stats.know * 1.1 + l.family.parentEdu * 0.5 + (l.flags.keyHigh ? 6 : 0) + (l.family.urban ? 3 : 0)) * provinceGk(l) + l.rng.normal() * 12;
            l.flags.gkScore = Math.round(score);
            if (score >= 60) { setGaokao(l, '一本'); milestone(l, '考上了一本'); return { text: '稳妥上岸，你考上了省里的一本院校。', tone: 'good' }; }
            if (score >= 48) { setGaokao(l, '二本'); return { text: '你被省内一所普通本科录取，专业是调剂的。', tone: 'neutral' }; }
            if (score >= 36) { setGaokao(l, '大专'); return { text: '你进了省内一所大专，学一门能找工作的专业。', tone: 'neutral' }; }
            setGaokao(l, '落榜'); return { text: '还是差了几分，本科线像一道过不去的坎。', tone: 'bad' };
          } },
          { label: '改走艺考/体育特长生', cond: function (l) { return l.stats.health > 60 || l.flags.interest === '运动' || l.flags.interest === '才艺'; }, run: function (l) {
            l.family.wealth *= 0.85;
            var score = (l.stats.know * 0.9 + l.stats.health * 0.3 + l.stats.social * 0.2) * provinceGk(l) + l.rng.normal() * 10;
            if (score >= 58) { setGaokao(l, '一本'); milestone(l, '通过艺考考上本科'); return { text: '专业课过了线，你以艺术（体育）类考生的身份考上本科。集训费花掉家里不少钱。', tone: 'good' }; }
            if (score >= 40) { setGaokao(l, '大专'); return { text: '艺考没过理想院校，最后去了大专。', tone: 'neutral' }; }
            setGaokao(l, '落榜'); return { text: '专业课和文化课都没过线，艺考路断。', tone: 'bad' };
          } },
          { label: '不读大学了，直接出去闯', run: function (l) { l.eduLevel = '高中'; l.flags.inSchool = false; l.flags.noCollege = true; addStat(l, 'social', 2); return { text: '你把准考证夹进书里，收拾行李去了南方。社会是另一所大学。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_repeat', min: 19, max: 19, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.gaokaoFail; },
        text: function () { return '落榜之后，摆在你面前的有几条路。'; },
        options: [
          { label: '再复读一年', run: function (l) {
            addStat(l, 'know', 7); addStat(l, 'happy', -4);
            var score = (l.stats.know * 1.1 + l.family.parentEdu * 0.5 + (l.flags.keyHigh ? 6 : 0)) * provinceGk(l) + l.rng.normal() * 10;
            if (score >= 48) { setGaokao(l, score >= 68 ? '211' : (score >= 58 ? '一本' : '二本')); milestone(l, '复读一年后考上本科'); return { text: '又苦读了一年，你终于考上了本科。复读班的墙上写着：只要学不死，就往死里学。', tone: 'good' }; }
            setGaokao(l, '大专'); return { text: '复读一年，分数只够大专。你决定不再耗下去了。', tone: 'neutral' };
          } },
          { label: '读大专，学门手艺', run: function (l) { setGaokao(l, '大专'); return { text: '你去了一所大专，学汽修、护理或计算机。', tone: 'neutral' }; } },
          { label: '直接工作', run: function (l) { l.eduLevel = '高中'; l.flags.inSchool = false; addStat(l, 'social', 2); return { text: '你跟着同乡进了城，开始了打工生涯。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_college', min: 19, max: 20, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.uni && l.flags.inSchool; },
        text: function () { return '大学几年，时间怎么花，会决定你毕业时的路。'; },
        options: [
          { label: '卷绩点、争取保研', run: function (l) { addStat(l, 'know', 7); addStat(l, 'social', -1); addStat(l, 'happy', -1); return { text: '你泡在图书馆和实验室，绩点排在专业前列。', tone: 'good' }; } },
          { label: '进学生会、入党', run: function (l) { l.flags.party = true; addStat(l, 'social', 6); addStat(l, 'know', 1); return { text: '你当上了学生干部，递交了入党申请书，认识了不少老师。', tone: 'good' }; } },
          { label: '做家教、兼职攒钱', run: function (l) { l.wealth += baseGdp(l) * 0.25; addStat(l, 'social', 2); addStat(l, 'know', 1); return { text: '你周末去做家教、发传单，第一次靠自己的本事挣到钱。', tone: 'neutral' }; } },
          { label: '谈恋爱、享受大学', run: function (l) { addStat(l, 'happy', 8); addStat(l, 'social', 3); addStat(l, 'know', -2); l.flags.campusLove = true; return { text: '你恋爱了，逃过课，吃过深夜烧烤。四年好像一眨眼就过去了。', tone: 'good' }; } }
        ]
      },
      {
        id: 'c_first_job', min: 19, max: 24, once: true,
        cond: function (l) { return l.world === 'china' && !l.flags.careerStart && !l.flags.inSchool && !l.deceased; },
        text: function (l) {
          if (l.eduLevel === '大学') return '毕业季到了。考研、考公、进大厂、回老家，每一条路都有人走。';
          if (l.eduLevel === '大专' || l.eduLevel === '职校') return '学成出来，你要找第一份真正的工作了。';
          return '十八九岁的你，站在了社会的门口。';
        },
        options: [
          { label: '考研深造', cond: function (l) { return l.eduLevel === '大学'; }, run: function (l) {
            l.flags.careerStart = true;
            if (l.stats.know > 52 || l.rng.chance(0.35)) { l.eduLevel = '硕士'; l.flags.masters = true; l.flags.inSchool = true; addStat(l, 'know', 6); milestone(l, '考研上岸'); return { text: '你熬过了初试和复试，成功上岸。实验室的灯又亮到了深夜。', tone: 'good' }; }
            setJobByName(l, '公司职员'); addStat(l, 'happy', -3); return { text: '考研失败。你收拾好心情，开始投简历找工作。', tone: 'bad' };
          } },
          { label: '考公考编，上岸求稳', cond: function (l) { return l.eduLevel === '大学' || l.eduLevel === '硕士' || l.eduLevel === '大专'; }, run: function (l) {
            l.flags.careerStart = true;
            var s = l.stats.know + (l.flags.party ? 8 : 0) + (l.family.urban ? 3 : 0) + l.rng.normal() * 12;
            if (s >= 52) { setJobByName(l, '公务员'); l.flags.publicJob = true; addStat(l, 'happy', 6); addStat(l, 'social', 3); milestone(l, '考公上岸'); return { text: '笔试、面试、体检、政审……你终于上岸了。家里摆了两桌酒。', tone: 'good' }; }
            setJobByName(l, '公司职员'); addStat(l, 'happy', -3); return { text: '差了几分没进面。你一边上班，一边把书留着，说“明年再战”。', tone: 'bad' };
          } },
          { label: '进大厂/互联网，拿高薪', cond: function (l) { return (l.eduLevel === '大学' || l.eduLevel === '硕士') && l.stats.know > 48; }, run: function (l) {
            l.flags.careerStart = true; setJobByName(l, '大厂研发'); l.flags.bigTech = true;
            addStat(l, 'health', -4); addStat(l, 'happy', 3); milestone(l, '进了互联网大厂'); return { text: '你拿到了一份让同学羡慕的offer，工位在写字楼高层，加班到十一点是常态。', tone: 'good' };
          } },
          { label: '进国企/事业单位', cond: function (l) { return l.eduLevel === '大学' || l.eduLevel === '大专' || l.eduLevel === '职校'; }, run: function (l) {
            l.flags.careerStart = true; setJobByName(l, '国企职工'); l.flags.publicJob = true;
            addStat(l, 'happy', 4); return { text: '你进了当地一家国企，工资不高但稳定，工牌挂在胸前挺神气。', tone: 'good' };
          } },
          { label: '去普通公司上班', run: function (l) { l.flags.careerStart = true; l.job = chooseJob(l); if (l.job) { l.flags.formalJob = !!l.job.formal; trackJob(l); } addStat(l, 'social', 2); return { text: '你成了千千万万上班族中的一员，开始了早高峰和打卡的日子。', tone: 'neutral' }; } },
          { label: '送外卖、跑网约车、做自媒体', run: function (l) { l.flags.careerStart = true; setJobByName(l, l.rng.pick(['外卖骑手', '网约车司机', '快递员', '直播主播', '自媒体创作者', '个体摊贩'])); addStat(l, 'health', -2); addStat(l, 'happy', 1); addStat(l, 'social', 1); return { text: '时间自由，收入不稳定。你在城市的大街小巷里讨生活，也拍视频记录日常。', tone: 'neutral' }; } },
          { label: '自己创业当老板', cond: function (l) { return (l.family.tier !== '贫困' && l.family.tier !== '温饱') || l.wealth > baseGdp(l) * 0.4; }, run: function (l) {
            l.flags.careerStart = true; setJobByName(l, '驿站/小店店主'); l.flags.business = true;
            if (l.rng.chance(0.42)) { l.flags.debt = baseGdp(l) * 1.8; addStat(l, 'happy', -4); return { text: '你盘了个小店（开了个工作室），不到一年就入不敷出，背上了债。', tone: 'bad' }; }
            addStat(l, 'happy', 5); addStat(l, 'social', 4); milestone(l, '开始创业'); return { text: '你开了自己的小店或公司，起早贪黑，但每一分钱都是自己的。', tone: 'good' };
          } }
        ]
      },
      {
        id: 'c_city', min: 23, max: 31, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.careerStart && !l.flags.citySet && !l.retired; },
        text: function (l) { return '在哪儿安身？大城市有机会也有房租，老家有房子也有人情。'; },
        options: [
          { label: '留在一线城市', cond: function (l) { return l.eduLevel === '大学' || l.eduLevel === '硕士' || l.flags.bigTech; }, run: function (l) {
            l.flags.citySet = true; l.flags.migrated = 1; l.flags.tier1 = true; l.incomeBoost = (l.incomeBoost || 1) * 1.22; addStat(l, 'happy', 3); addStat(l, 'health', -2); addStat(l, 'social', -2);
            milestone(l, '留在一线城市打拼'); return { text: '你在城市边缘合租了一间次卧，每天通勤两小时。霓虹灯很亮，房租每年都涨。', tone: 'neutral' };
          } },
          { label: '去省会或新一线', run: function (l) { l.flags.citySet = true; l.flags.migrated = 1; l.incomeBoost = (l.incomeBoost || 1) * 1.1; addStat(l, 'social', 1); addStat(l, 'happy', 1); return { text: '你在省会找了份工作，房价比一线低一些，离家也近一些。', tone: 'neutral' }; } },
          { label: '回老家县城考编/上班', run: function (l) { l.flags.citySet = true; l.incomeBoost = (l.incomeBoost || 1) * 0.85; addStat(l, 'happy', 4); addStat(l, 'social', 4); addStat(l, 'health', 2); return { text: '你回到小城，工资不高但生活成本低，骑车十分钟就能到单位。', tone: 'good' }; } },
          { label: '回农村老家', cond: function (l) { return !l.family.urban; }, run: function (l) { l.flags.citySet = true; l.incomeBoost = (l.incomeBoost || 1) * 0.65; addStat(l, 'happy', 3); addStat(l, 'social', 5); return { text: '你回到了生养你的村子，守着几亩地和老屋。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_marry', min: 25, max: 34, once: true,
        cond: function (l) { return l.world === 'china' && !l.flags.married && !l.flags.noMarry; },
        text: function (l) {
          if (l.gender === 'm') return '过年回家，亲戚围上来问：有对象了吗？房子买了吗？' + (l.province && l.province.region !== 'east' ? '当地的彩礼行情不低。' : '');
          return '过了二十五六岁，妈妈开始频繁转发“优质青年”的资料给你。';
        },
        options: [
          { label: '自由恋爱，和喜欢的人结婚', run: function (l) { l.flags.married = true; l.marriedAge = l.age; l.spouse = makeChinaName(l.rng, l.gender === 'm' ? 'f' : 'm', l.birthYear); l.wealth -= baseGdp(l) * 0.6; addStat(l, 'happy', 7); addStat(l, 'social', 3); milestone(l, '结婚成家'); return { text: '婚礼上你们交换了戒指，敬了一圈酒。日子从两个人一起还花呗开始。', tone: 'good' }; } },
          { label: '接受相亲，条件合适就成家', run: function (l) {
            l.flags.married = true; l.marriedAge = l.age; l.spouse = makeChinaName(l.rng, l.gender === 'm' ? 'f' : 'm', l.birthYear);
            var caili = (l.gender === 'm' && l.province && l.province.region !== 'east') ? baseGdp(l) * 1.3 : 0;
            if (caili > 0) { l.flags.debt += caili; }
            addStat(l, 'happy', 3); addStat(l, 'social', 3); milestone(l, '相亲结婚');
            return { text: '见面、吃饭、见家长、谈条件。一切都按流程走完' + (caili > 0 ? '，彩礼和婚礼让家里背上了一笔债。' : '。') + '感情可以慢慢培养。', tone: 'neutral' };
          } },
          { label: '不将就，一个人过', run: function (l) { l.flags.noMarry = true; addStat(l, 'happy', 3); addStat(l, 'know', 2); addStat(l, 'social', -2); return { text: '你说：一个人也能过得很好。父母叹了口气，年年还在催。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_house', min: 27, max: 42, once: true,
        cond: function (l) { return l.world === 'china' && !l.flags.ownsHouse && !l.flags.houseDecision && !l.retired; },
        text: function (l) { return '攒了几年钱，首付还差一些。要不要买房？'; },
        options: [
          { label: '掏空六个钱包+房贷，买一线/省会房', cond: function (l) { return l.flags.tier1 || l.family.tier === '中产' || l.family.tier === '富裕' || l.wealth > baseGdp(l) * 3; }, run: function (l) {
            l.flags.houseDecision = true; l.flags.ownedHouse = true; l.flags.houseYear = l.age;
            var price = baseGdp(l) * (l.flags.tier1 ? 12 : 7);
            l.flags.debt += price * 0.62; l.wealth -= price * 0.22; addStat(l, 'happy', 5); addStat(l, 'health', -2);
            milestone(l, '背上了30年房贷'); return { text: '你签下购房合同和三十年的贷款，成了“有房的人”，也成了给银行打工的人。', tone: 'neutral' };
          } },
          { label: '在县城/老家买一套', run: function (l) {
            l.flags.houseDecision = true; l.flags.ownedHouse = true; l.flags.houseYear = l.age;
            var price = baseGdp(l) * 3.2; l.flags.debt += price * 0.4; l.wealth -= price * 0.2; addStat(l, 'happy', 4);
            return { text: '你在县城（老家）买了房，月供压力不大，房子多数时间空着。', tone: 'good' };
          } },
          { label: '不买，继续租房', run: function (l) { l.flags.houseDecision = true; addStat(l, 'know', 1); addStat(l, 'happy', -1); return { text: '你说房价太高了，量力而行。房东每年涨一次租，你搬了三次家。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_kid', min: 28, max: 41, once: false,
        cond: function (l) { return l.world === 'china' && l.flags.married && !l.flags.dink && (l.flags.kids < 3) && (l.flags.kidDecline || 0) < 2 && l.age >= (l.flags.kids === 0 ? 28 : 32 + l.flags.kids * 2); },
        text: function (l) { return l.flags.kids === 0 ? '双方父母开始明里暗里催生：“趁我们还能带得动。”' : '家里又提起要不要再要一个孩子。'; },
        options: [
          { label: '生一个', run: function (l) { l.flags.kids++; l.flags.newbornYear = l.age; l.wealth -= baseGdp(l) * 0.25; addStat(l, 'happy', 6); addStat(l, 'health', -2); addStat(l, 'social', 2); milestone(l, '成为父母'); return { text: '产房外你来回踱步。孩子抱出来的那一刻，你觉得自己一下子长大了。', tone: 'good' }; } },
          { label: '再要一个，儿女双全', cond: function (l) { return l.flags.kids >= 1; }, run: function (l) { l.flags.kids++; l.flags.newbornYear = l.age; l.wealth -= baseGdp(l) * 0.3; addStat(l, 'happy', 4); addStat(l, 'health', -3); return { text: '家里添了第二个孩子。开销翻了一倍，笑声也多了。', tone: 'good' }; } },
          { label: '先不要，过好眼下', run: function (l) { l.flags.kidDecline = (l.flags.kidDecline || 0) + 1; addStat(l, 'happy', 2); return { text: '你们算了算房贷和奶粉钱，决定再等等。', tone: 'neutral' }; } },
          { label: '决定做丁克，不生孩子', run: function (l) { l.flags.dink = true; addStat(l, 'happy', 3); addStat(l, 'social', -2); return { text: '你们决定把人生留给自己。长辈不理解，你们已经不想解释了。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_jiwa', min: 40, max: 52, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.kids > 0 && !l.flags.jiwaDone; },
        text: function () { return '孩子的成绩在班里不上不下。家长群里，别人家的孩子都在上补习班。'; },
        options: [
          { label: '鸡娃：报班、买学区房、盯着写作业', run: function (l) { l.flags.jiwaDone = true; l.flags.jiwa = true; l.wealth -= baseGdp(l) * 1.2; addStat(l, 'happy', -3); addStat(l, 'know', 2); addStat(l, 'social', 2); return { text: '周末排满了补习班，你陪读到深夜。孩子成绩上去了，话却少了。', tone: 'neutral' }; } },
          { label: '佛系养娃，健康快乐就好', run: function (l) { l.flags.jiwaDone = true; addStat(l, 'happy', 4); addStat(l, 'health', 2); return { text: '你退了两个补习班，周末带孩子去公园。成绩一般就一般吧。', tone: 'good' }; } },
          { label: '咬牙送孩子出国读书', cond: function (l) { return l.wealth > baseGdp(l) * 6; }, run: function (l) { l.flags.jiwaDone = true; l.flags.kidAbroad = true; l.wealth -= baseGdp(l) * 3; addStat(l, 'happy', 2); addStat(l, 'social', 3); return { text: '你把孩子送上了出国的飞机。机场里你挥着手，心里空了一块。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_35', min: 32, max: 42, once: true,
        cond: function (l) { return l.world === 'china' && l.flags.careerStart && l.job && !l.retired && !l.flags.c35; },
        text: function (l) { return '“35岁危机”上了热搜。公司里年轻同事越来越多，你开始被叫“老师”。'; },
        options: [
          { label: '自学AI工具和管理，往上游走', run: function (l) { l.flags.c35 = true; l.flags.aiSkill = true; addStat(l, 'know', 5); l.job.mult = Math.max(1.35, l.job.mult * 1.15); l.job.name = l.job.name + '（带团队）'; return { text: '你硬着头皮学新工具、带新人，成了团队里“懂业务又懂AI”的那个人。', tone: 'good' }; } },
          { label: '搞副业：晚上跑单、做自媒体', run: function (l) { l.flags.c35 = true; l.incomeBoost = (l.incomeBoost || 1) * 1.12; addStat(l, 'health', -4); addStat(l, 'happy', 1); return { text: '你下班后拍视频、接私活、跑网约车。副业没让你暴富，但让你心里有底。', tone: 'neutral' }; } },
          { label: '考公考编，最后再搏一次', cond: function (l) { return l.eduLevel === '大学' || l.eduLevel === '硕士' || l.eduLevel === '大专'; }, run: function (l) { l.flags.c35 = true; if (l.stats.know + l.rng.normal() * 12 >= 56) { setJobByName(l, '公务员'); l.flags.publicJob = true; addStat(l, 'happy', 6); return { text: '赶在年龄门槛之前，你上岸了。工资少了，睡眠多了。', tone: 'good' }; } addStat(l, 'happy', -3); return { text: '没有考上。你把教材收进柜子，继续回公司打卡。', tone: 'bad' }; } },
          { label: '拿N+1走人，换条路', run: function (l) { l.flags.c35 = true; l.wealth += baseGdp(l) * 0.8; setJobByName(l, l.rng.pick(['网约车司机', '外卖骑手', '自媒体创作者', '个体摊贩'])); addStat(l, 'happy', -2); addStat(l, 'social', -2); return { text: '你签了离职协议，拿着补偿金走出写字楼。接下来干什么，还没想好。', tone: 'neutral' }; } },
          { label: '继续埋头干活，不折腾', run: function (l) { l.flags.c35 = true; l.incomeFactor = 0.9; addStat(l, 'happy', -2); return { text: '你选择稳住。工资没涨，活儿没少，好在饭碗还在。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_parents', min: 45, max: 62, once: true,
        cond: function (l) { return l.world === 'china' && !l.flags.parentsDone; },
        text: function (l) { return '父母年纪大了，身体一天不如一天。' + (l.family.onlyChild ? '作为独生子女，没有人和你分担。' : '兄弟姐妹几个商量着怎么安排。'); },
        options: [
          { label: '把父母接到身边住', run: function (l) { l.flags.parentsDone = true; addStat(l, 'social', 4); addStat(l, 'happy', 2); l.wealth -= baseGdp(l) * 0.4; return { text: '父母搬来和你同住，帮你做饭带娃，也把老家的话带进了城。', tone: 'good' }; } },
          { label: '请护工/送养老院', run: function (l) { l.flags.parentsDone = true; l.wealth -= baseGdp(l) * 1.3; addStat(l, 'happy', -2); addStat(l, 'social', 1); return { text: '你选了条件还不错的养老院，每周去看一次。每次离开时，都不敢回头。', tone: 'neutral' }; } },
          { label: '辞掉工作回老家照顾', run: function (l) { l.flags.parentsDone = true; l.incomeBoost = (l.incomeBoost || 1) * 0.8; addStat(l, 'social', 5); addStat(l, 'happy', -2); addStat(l, 'health', -2); milestone(l, '回老家照顾父母'); return { text: '你把城里的工作辞了，回老家陪着父母。钱少了，但他们的最后几年不孤单。', tone: 'neutral' }; } },
          { label: '和兄弟姐妹轮流出钱出力', cond: function (l) { return l.family.siblings > 0; }, run: function (l) { l.flags.parentsDone = true; l.wealth -= baseGdp(l) * 0.6; addStat(l, 'social', 2); return { text: '你们排了班，一家管几个月。虽有争吵，终归有人一起扛。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_retire', min: 58, max: 63, once: true,
        cond: function (l) { return l.world === 'china' && l.job && !l.retired; },
        text: function (l) { return l.flags.publicJob ? '到了快退休的年纪，单位里开始办手续了。' : '到了快退休的年纪，养老金的事提上了日程。'; },
        options: [
          { label: '按时退休，领养老金', run: function (l) { l.retired = true; l.lastIncome = l.income; addStat(l, 'happy', 5); addStat(l, 'health', 2); milestone(l, '退休了'); return { text: '你办完了退休手续，拿到了退休证。从此不用打卡了。', tone: 'good' }; } },
          { label: '延迟退休，再干几年', run: function (l) { addStat(l, 'happy', -1); l.flags.workLonger = true; return { text: '新政策说要多干几年。你看着办公室里比你年轻三十岁的同事，叹了口气。', tone: 'neutral' }; } },
          { label: '退而不休，找点零活干', run: function (l) { l.retired = true; setJobByName(l, l.rng.pick(['保安', '保洁员', '驿站/小店店主'])); addStat(l, 'happy', 2); return { text: '你闲不住，在家门口找了份看店（保安、保洁）的活，一个月两千多，当锻炼身体。', tone: 'neutral' }; } }
        ]
      },
      {
        id: 'c_old', min: 68, max: 82, once: true,
        cond: function (l) { return l.world === 'china' && !l.deceased; },
        text: function (l) { return '七十多岁，清晨的公园里都是同龄人。'; },
        options: [
          { label: '帮子女带孙辈', cond: function (l) { return l.flags.kids > 0; }, run: function (l) { addStat(l, 'happy', 5); addStat(l, 'social', 4); addStat(l, 'health', -2); return { text: '你成了“老漂族”或接娃大军的一员，早上送、下午接，累并快乐着。', tone: 'good' }; } },
          { label: '跳广场舞、上老年大学', run: function (l) { addStat(l, 'happy', 6); addStat(l, 'social', 5); addStat(l, 'health', 3); return { text: '你加入了小区合唱团（广场舞队、老年大学），认识了新朋友，精神头比退休前还好。', tone: 'good' }; } },
          { label: '趁走得动，出去旅游看世界', run: function (l) { l.wealth -= Math.min(l.wealth * 0.15, baseGdp(l) * 1.5); addStat(l, 'happy', 7); addStat(l, 'health', 2); milestone(l, '晚年出去旅行'); return { text: '你和老伴（老友）报了个旅行团，去了年轻时只在地图上看过的地方。', tone: 'good' }; } },
          { label: '安安静静过日子', run: function (l) { addStat(l, 'happy', 3); addStat(l, 'health', 1); return { text: '你买菜、做饭、晒太阳、看新闻联播。日子慢下来了。', tone: 'good' }; } }
        ]
      }
    ];
  }
  var CN_DECISIONS = chinaDecisionsAdd();
  for (var ci = 0; ci < CN_DECISIONS.length; ci++) DECISIONS.push(CN_DECISIONS[ci]);

  /* ---------- 中国人生 · 扩充抉择（职业/家庭/风险/晚年） ---------- */
  var CN_MORE = [
    {
      id: 'c_leftbehind', min: 13, max: 16, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.leftBehind; },
      text: function () { return '爸妈在城里站稳了脚跟，问你要不要去城里读书。'; },
      options: [
        { label: '去城里，和爸妈一起生活', run: function (l) { l.flags.leftBehind = false; l.flags.migrated = 1; addStat(l, 'happy', 5); addStat(l, 'social', 3); addStat(l, 'know', 2); return { text: '你转学到城里的学校，住进了城中村的小屋。一家人终于在一起了。', tone: 'good' }; } },
        { label: '留在老家，和伙伴们读完初中', run: function (l) { addStat(l, 'know', 1); addStat(l, 'social', 2); return { text: '你留在熟悉的村子，周末和伙伴去河边玩。爸妈的电话每周打一次。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_military', min: 18, max: 20, once: true,
      cond: function (l) { return l.world === 'china' && !l.flags.uni && !l.flags.married && l.stats.health > 55 && l.eduLevel !== '未上学'; },
      text: function () { return '征兵的消息传到了镇上，你动了去部队试试的念头。'; },
      options: [
        { label: '报名参军，去部队锻炼', run: function (l) {
          if (l.stats.health + l.rng.normal() * 8 > 52) { l.flags.served = true; addStat(l, 'health', 8); addStat(l, 'know', 3); addStat(l, 'social', 3); milestone(l, '参军入伍'); return { text: '你穿上了绿军装。站岗、拉练、叠豆腐块，两年后你像换了一个人。', tone: 'good' }; }
          addStat(l, 'happy', -2); return { text: '体检那关差了一点，没能去成。你在报名处门口站了很久。', tone: 'neutral' };
        } },
        { label: '还是去上学或打工', run: function (l) { return { text: '你送走了去当兵的同村伙伴，自己留在原地继续过日子。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_side_hustle', min: 26, max: 46, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.careerStart && !l.retired && !l.flags.sideDone; },
      text: function () { return '下班后的时间，你琢磨着能不能多挣一点。'; },
      options: [
        { label: '下班做副业：摆摊、跑单或做自媒体', run: function (l) { l.flags.sideDone = true; l.incomeBoost = (l.incomeBoost || 1) * 1.12; addStat(l, 'health', -4); addStat(l, 'happy', 1); addStat(l, 'know', 2); return { text: '你白天上班，晚上出摊（跑单、剪视频）。累是真累，可钱包鼓了一点。', tone: 'neutral' }; } },
        { label: '专注主业，争取升职', run: function (l) { l.flags.sideDone = true; if (l.stats.know > 45) { l.job.mult = (l.job ? l.job.mult : 1) * 1.1; addStat(l, 'happy', 3); return { text: '你把精力都放在本职工作上，年底评优名单里有你的名字。', tone: 'good' }; } addStat(l, 'happy', 1); return { text: '你安安稳稳地做好手头的事，没有惊喜，也没有波澜。', tone: 'neutral' }; } },
        { label: '下班就休息，把身体养好', run: function (l) { l.flags.sideDone = true; addStat(l, 'health', 4); addStat(l, 'happy', 3); return { text: '你说钱挣不完，下班后的晚饭和散步才是自己的。', tone: 'good' }; } }
      ]
    },
    {
      id: 'c_loan', min: 23, max: 44, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.careerStart && !l.flags.loanDone; },
      text: function () { return '手头突然紧了起来：房租、家里急用、或者一笔说大不大的开销。'; },
      options: [
        { label: '和亲友周转一下', run: function (l) { l.flags.loanDone = true; addStat(l, 'social', 1); addStat(l, 'happy', 1); return { text: '你硬着头皮开了口，表哥（表姐、老同学）二话没说转来了钱。你记着这份情。', tone: 'neutral' }; } },
        { label: '去正规银行办贷款', run: function (l) { l.flags.loanDone = true; l.flags.debt += baseGdp(l) * 0.5; addStat(l, 'happy', 1); return { text: '你跑了两趟银行，把材料凑齐，办下了一笔正规贷款。利息不高，心里踏实。', tone: 'neutral' }; } },
        { label: '点开手机里“低息秒到账”的广告', run: function (l) {
          l.flags.loanDone = true;
          if (l.rng.chance(0.6)) { l.flags.debt += baseGdp(l) * 1.8; addStat(l, 'happy', -6); addStat(l, 'health', -2); return { text: '手续费、服务费、逾期费滚成一团，催收电话一个接一个。你这才知道，天底下没有“低息秒到账”的便宜钱。', tone: 'bad', ref: '提示：借贷请选择持牌正规机构；遇到暴力催收可向 12378 或公安机关反映' }; }
          return { text: '你看了半天，还是默默关掉了页面——利息算下来太吓人。', tone: 'neutral' };
        } }
      ]
    },
    {
      id: 'c_marriage_crisis', min: 32, max: 58, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.married && l.stats.happy < 58 && !l.flags.crisisDone; },
      text: function () { return '结婚多年，日子被柴米油盐磨得没了话。有一晚，你们又为了小事吵了起来。'; },
      options: [
        { label: '坐下来好好谈，把这些年的委屈说出来', run: function (l) { l.flags.crisisDone = true; addStat(l, 'happy', 6); addStat(l, 'social', 3); return { text: '你们聊到半夜，都哭了。第二天早上，他（她）给你煮了碗面。日子还得一起过。', tone: 'good' }; } },
        { label: '请个假，两个人出去走走', run: function (l) { l.flags.crisisDone = true; l.wealth -= baseGdp(l) * 0.5; addStat(l, 'happy', 7); addStat(l, 'social', 2); return { text: '你们去了年轻时想去的海边，拍了一张不太好看的合照，却都笑得很真。', tone: 'good' }; } },
        { label: '各过各的，冷着', run: function (l) { l.flags.crisisDone = true; addStat(l, 'happy', -4); addStat(l, 'health', -2); return { text: '你们在同一个屋檐下，像两个租客。谁也没提那两个字。', tone: 'bad' }; } },
        { label: '好聚好散，协议离婚', run: function (l) { l.flags.crisisDone = true; l.flags.married = false; l.flags.divorced = true; l.spouse = null; addStat(l, 'happy', 2); addStat(l, 'social', -2); addStat(l, 'know', 2); milestone(l, '结束了一段婚姻'); return { text: '你们心平气和地分开了。办完手续那天，你一个人吃了顿火锅，竟觉得轻松。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_house_delay', min: 30, max: 52, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.ownedHouse && l.flags.debt > baseGdp(l) * 1.5 && !l.flags.houseDelayDone; },
      text: function () { return '开发商通知：房子要延期交付。业主群里吵成了一锅粥。'; },
      options: [
        { label: '和业主们一起走法律途径维权', run: function (l) { l.flags.houseDelayDone = true; addStat(l, 'know', 2); addStat(l, 'social', 2); if (l.rng.chance(0.55)) { l.wealth += baseGdp(l) * 0.4; return { text: '你们请了律师、递了材料，半年后拿到了延期违约金，房子也终于交了钥匙。', tone: 'good', ref: '参考：购房合同纠纷可向住建部门、12315 或法院寻求帮助' }; } addStat(l, 'happy', -3); return { text: '维权耗了小一年，房子还是拖了又拖。你学会了看合同里的小字。', tone: 'neutral' }; } },
        { label: '继续还月供，等交房', run: function (l) { l.flags.houseDelayDone = true; addStat(l, 'happy', -3); return { text: '你一边还着月供，一边租房住。每次路过工地都要多看一眼。', tone: 'neutral' }; } },
        { label: '把房子转手止损', run: function (l) { l.flags.houseDelayDone = true; l.flags.ownedHouse = false; l.flags.debt = Math.max(0, l.flags.debt * 0.6); addStat(l, 'happy', -2); addStat(l, 'know', 2); return { text: '你算了算账，决定割肉出手。损失不小，但压在身上的石头也轻了。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_career_switch', min: 28, max: 48, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.careerStart && l.job && !l.retired && !l.flags.switchDone; },
      text: function () { return '干了几年，你越来越觉得这份工作不适合自己。'; },
      options: [
        { label: '报班学技能，转行重来', run: function (l) { l.flags.switchDone = true; l.wealth -= baseGdp(l) * 0.6; addStat(l, 'know', 5); setJobByName(l, l.rng.pick(['程序员', '设计师', '电工/焊工', '厨师', '会计', '新媒体编辑', '汽修技师', '健身教练'])); addStat(l, 'happy', 3); return { text: '你花了半年时间学习、考证，换了一个新行当。收入先降了一点，人却活了过来。', tone: 'good' }; } },
        { label: '回老家找份安稳的工作', run: function (l) { l.flags.switchDone = true; l.flags.citySet = true; l.incomeBoost = (l.incomeBoost || 1) * 0.88; setJobByName(l, l.rng.pick(['社区工作者/网格员', '国企职工', '事业编教师', '公司职员', '驿站/小店店主'])); addStat(l, 'happy', 4); addStat(l, 'social', 4); addStat(l, 'health', 2); return { text: '你回到了熟悉的城市，工资少了一截，但下班后能陪父母吃饭。', tone: 'good' }; } },
        { label: '辞掉工作，自己做点小生意', run: function (l) { l.flags.switchDone = true; setJobByName(l, l.rng.pick(['驿站/小店店主', '个体摊贩', '直播主播', '自媒体创作者', '农家乐老板'])); if (l.rng.chance(0.4)) { l.flags.debt += baseGdp(l) * 1.2; addStat(l, 'happy', -2); return { text: '店铺开张三个月，客流一直上不来，租金却一天不能少。你开始睡不着觉。', tone: 'bad' }; } addStat(l, 'happy', 5); addStat(l, 'social', 2); return { text: '你把自己的小摊（小店、账号）支了起来，从早忙到晚，心里却踏实。', tone: 'good' }; } },
        { label: '再熬一熬，哪份工作都差不多', run: function (l) { l.flags.switchDone = true; addStat(l, 'happy', -2); return { text: '你把辞职信在草稿箱里存了又删。明天的闹钟照旧响起。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_travel', min: 30, max: 65, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.careerStart && !l.flags.travelDone; },
      text: function () { return '年假攒了好几年，你想着该带家人出去看看了。'; },
      options: [
        { label: '带父母（孩子）出去旅游一趟', cond: function (l) { return l.wealth > baseGdp(l) * 0.3 || l.income > baseGdp(l) * 0.6; }, run: function (l) { l.flags.travelDone = true; l.flags.travelYear = l.age; l.wealth -= baseGdp(l) * 0.8; addStat(l, 'happy', 8); addStat(l, 'social', 4); milestone(l, '带家人去旅游'); return { text: '你们去了远方的大城市（海边、古镇），拍了很多照片。爸妈回来跟邻居说了整整一个月。', tone: 'good' }; } },
        { label: '省下钱，以后再说', run: function (l) { l.flags.travelDone = true; addStat(l, 'know', 1); return { text: '你关掉了订票软件，对自己说：等以后有钱有闲了再去。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_startup', min: 25, max: 45, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.careerStart && !l.flags.startupDone && l.wealth > baseGdp(l) * 1.2; },
      text: function () { return '一个老同学找到你，说有个稳赚不赔的项目，想拉你合伙。'; },
      options: [
        { label: '拿出一笔钱，一起干', run: function (l) {
          l.flags.startupDone = true; var stake = Math.min(l.wealth * 0.35, baseGdp(l) * 1.6); l.wealth -= stake;
          if (l.rng.chance(0.35)) { l.wealth += stake * 2.4; addStat(l, 'happy', 6); addStat(l, 'social', 3); milestone(l, '合伙做生意赚了一笔'); return { text: '第一年就回了本。你请老同学吃了顿饭，两个人都喝红了脸。', tone: 'good' }; }
          addStat(l, 'happy', -5); addStat(l, 'social', -2); return { text: '项目黄了，老同学也联系不上了。你把这笔钱当成人生学费。', tone: 'bad' };
        } },
        { label: '只借一小笔，不参与', run: function (l) { l.flags.startupDone = true; l.wealth -= baseGdp(l) * 0.4; if (l.rng.chance(0.5)) { l.wealth += baseGdp(l) * 0.5; addStat(l, 'social', 2); return { text: '他还上了钱，还请你吃饭，说你是真朋友。', tone: 'good' }; } addStat(l, 'social', -1); return { text: '钱大概率是要不回来了，好在数目不大。', tone: 'neutral' }; } },
        { label: '婉拒，守住自己的日子', run: function (l) { l.flags.startupDone = true; addStat(l, 'know', 1); return { text: '你说自己不懂行，不敢投。后来听说那个项目果然出了问题。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_kid_rebel', min: 40, max: 58, once: true,
      cond: function (l) { return l.world === 'china' && l.flags.kids > 0 && !l.flags.kidRebelDone; },
      text: function () { return '孩子上中学后像变了个人：关着房门、不说话，成绩一落千丈。'; },
      options: [
        { label: '放下架子，认真听孩子说', run: function (l) { l.flags.kidRebelDone = true; addStat(l, 'social', 4); addStat(l, 'happy', 3); addStat(l, 'know', 1); return { text: '你们聊了一个晚上。你才知道孩子在学校被孤立了。第二天你俩一起去吃了顿烤肉。', tone: 'good' }; } },
        { label: '严厉管教，收手机、报补习班', run: function (l) { l.flags.kidRebelDone = true; addStat(l, 'happy', -3); l.wealth -= baseGdp(l) * 0.4; return { text: '孩子摔门吼了一句“你根本不懂我”。房门关得更紧了。', tone: 'bad' }; } },
        { label: '找老师和心理老师帮忙', run: function (l) { l.flags.kidRebelDone = true; addStat(l, 'social', 2); addStat(l, 'happy', 2); return { text: '班主任做了几次家访，建议别把分数当成唯一的事。你开始学着少说两句。', tone: 'neutral' }; } }
      ]
    },
    {
      id: 'c_old_health', min: 64, max: 82, once: true,
      cond: function (l) { return l.world === 'china' && l.stats.health < 62 && !l.flags.oldHealthDone; },
      text: function () { return '最近看东西有点花，爬两层楼就喘。社区医院就在路口。'; },
      options: [
        { label: '听医生的，按时吃药、定期复查', run: function (l) { l.flags.oldHealthDone = true; l.flags.healthCheck = true; l.flags.hospitalYear = l.age; l.wealth -= baseGdp(l) * 0.25; addStat(l, 'health', 7); addStat(l, 'happy', 2); return { text: '你办了慢病卡，医保报销了大头。血压稳住了，人也精神了。', tone: 'good' }; } },
        { label: '嫌麻烦，自己扛着', run: function (l) { l.flags.oldHealthDone = true; addStat(l, 'health', -5); addStat(l, 'happy', -2); return { text: '你说老毛病了不碍事。孩子们劝了几次，你摆摆手：“别花那冤枉钱。”', tone: 'neutral' }; } }
      ]
    }
  ];
  for (var cmi = 0; cmi < CN_MORE.length; cmi++) DECISIONS.push(CN_MORE[cmi]);

  function findDecision(id) {
    for (var i = 0; i < DECISIONS.length; i++) if (DECISIONS[i].id === id) return DECISIONS[i];
    return null;
  }

  function eligibleDecision(life) {
    for (var i = 0; i < DECISIONS.length; i++) {
      var d = DECISIONS[i];
      if (d.once && life._doneChoices[d.id]) continue;
      if (!d.once && life._doneChoices[d.id] && life.age < life._doneChoices[d.id] + 2) continue;
      if (life.age < d.min || life.age > d.max) continue;
      if (d.id === 'marriage' && life._doneChoices['marriage'] && life.flags.married) continue;
      if (d.cond && !d.cond(life)) continue;
      var opts = availableOptions(life, d);
      if (!opts.length) continue;
      return { def: d, options: opts };
    }
    return null;
  }
  function availableOptions(life, def) {
    var out = [];
    for (var i = 0; i < def.options.length; i++) {
      var o = def.options[i];
      if (o.cond && !o.cond(life)) continue;
      out.push(o);
    }
    return out;
  }

  /* ---------- 随机事件池 ---------- */
  function ev(id, min, max, cond, run, maxTimes) {
    return { id: id, min: min, max: max, cond: cond, run: run, maxTimes: maxTimes || 2 };
  }
  function hasTrait(life, ch) { return life.country.traits.indexOf(ch) >= 0; }
  function haveParentsUntil(life) { return life.age < (42 + life.rng.int(0, 18)); }

  var EVENTS = [
    ev('sibling', 1, 9, function (l) { return l.family.siblings < 4 && l.rng.chance(0.55); }, function (l) {
      l.family.siblings++; addStat(l, 'social', 3); addStat(l, 'happy', 2); addStat(l, 'health', -1);
      return { text: '家里又添了一个孩子。你成了哥哥或姐姐，妈妈更辛苦了。', tone: 'neutral' };
    }, 4),
    ev('play', 3, 11, function () { return true; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 2);
      return { text: l.rng.pick(['你和伙伴们在巷子里疯跑了一整个下午，直到各家各户喊吃饭。', '你们用废纸板和石子搭了个秘密基地，谁也不许大人知道。', '夏天的傍晚，你追着蜻蜓跑过田埂，鞋子上全是泥。']), tone: 'good' };
    }, 4),
    ev('school_praise', 6, 17, function (l) { return l.flags.inSchool; }, function (l) {
      addStat(l, 'know', 3); addStat(l, 'happy', 3);
      return { text: '老师在全班面前念了你的作文，说你将来会有出息。你低着头，耳朵却红了一片。', tone: 'good' };
    }, 3),
    ev('bully', 7, 15, function (l) { return l.flags.inSchool; }, function (l) {
      addStat(l, 'happy', -3); addStat(l, 'social', -2);
      return { text: '学校里有人拿你的口音和衣服开玩笑。你把委屈咽了下去，没告诉家里。', tone: 'bad' };
    }, 2),
    ev('exam_top', 9, 17, function (l) { return l.flags.inSchool && l.stats.know > 45; }, function (l) {
      addStat(l, 'know', 4); addStat(l, 'happy', 4); l.flags.scholarship = true;
      return { text: '期末考试你考了年级前几名，拿到了一张奖状和一点奖学金。', tone: 'good' };
    }, 2),
    ev('exam_fail', 9, 17, function (l) { return l.flags.inSchool && l.stats.know < 38; }, function (l) {
      addStat(l, 'happy', -2); addStat(l, 'know', 1);
      return { text: '成绩单发下来，数学只考了三十几分。你把它揉成一团，又小心地展平。', tone: 'bad' };
    }, 2),
    ev('hobby_grow', 8, 60, function (l) { return !!l.flags.interest; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'know', 1);
      if (l.flags.interest === '运动') addStat(l, 'health', 2);
      if (l.flags.interest === '读书') addStat(l, 'know', 2);
      if (l.flags.interest === '朋友') addStat(l, 'social', 2);
      return { text: '你把' + l.flags.interest + '这件事坚持了下来。它算不上多大的成就，却总能让你心里安静下来。', tone: 'good' };
    }, 3),
    ev('pet', 6, 14, function () { return true; }, function (l) {
      addStat(l, 'happy', 5); addStat(l, 'social', 2);
      return { text: '家里养了一只小狗（或者小猫），它总在门口等你回家。你第一次懂得了什么叫“责任”。', tone: 'good' };
    }, 1),
    ev('hot_heatwave', 0, 90, function (l) { return hasTrait(l, 'h'); }, function (l) {
      addStat(l, 'health', -2); addStat(l, 'happy', -1);
      return { text: '这一年热浪连续几十天，空气烫得发白。电扇转个不停，夜里也睡不着。', tone: 'neutral' };
    }, 3),
    ev('cold_severe', 0, 90, function (l) { return hasTrait(l, 'c'); }, function (l) {
      addStat(l, 'health', -2);
      return { text: '冬天漫长而寒冷，水管冻裂了，你裹着厚衣服搓着手过完了这个月。', tone: 'neutral' };
    }, 2),
    ev('malaria', 0, 45, function (l) { return hasTrait(l, 'm'); }, function (l) {
      addStat(l, 'health', -4); l.wealth -= l.country.gdp * 0.08;
      return { text: '你发起了高烧，忽冷忽热，被送到卫生所打了针。医生说是蚊子带来的病。', tone: 'bad', ref: '世卫组织：疟疾高负担国家主要分布在热带非洲与南亚' };
    }, 4),
    ev('cough_ill', 1, 70, function (l) { return l.stats.health < 62 || hasTrait(l, 't'); }, function (l) {
      addStat(l, 'health', -3); l.wealth -= l.country.gdp * 0.12;
      return { text: l.rng.pick(['一场拖了半个月的咳嗽，咳得胸口发疼。', '你染上了肺炎，在医院输了几瓶液才好。', '肠胃闹了几天，整个人瘦了一圈。']), tone: 'bad' };
    }, 4),
    ev('traffic', 10, 75, function (l) { return true; }, function (l) {
      if (l.rng.chance(0.18)) { addStat(l, 'health', -18); l.wealth -= l.country.gdp * 0.5; return { text: '一辆车子在路口撞上了你。你在病床上躺了三个月，腿里多了一块钢板。', tone: 'bad' }; }
      addStat(l, 'health', -3); addStat(l, 'happy', -2);
      return { text: '你亲眼看见一场交通事故，人群围了很久。那天回家，你走得特别慢。', tone: 'neutral' };
    }, 2),
    ev('disaster', 0, 90, function (l) { return hasTrait(l, 'd'); }, function (l) {
      addStat(l, 'health', -4); addStat(l, 'happy', -4); l.wealth -= l.country.gdp * 0.6;
      return { text: l.rng.pick(['一场洪水冲进了家，家具泡在水里。', '台风掀翻了屋顶，一家人挤在亲戚家住了半个月。', '地震让整条街的墙都裂了，你在空地上过了一夜。']), tone: 'bad' };
    }, 2),
    ev('friend_made', 6, 78, function (l) { return true; }, function (l) {
      addStat(l, 'social', 4); addStat(l, 'happy', 4);
      return { text: '你认识了一个新朋友，' + l.rng.pick(['你们坐在路边聊了一下午，好像认识了十年。', '对方教了你一件你没想过的事。', '你们约好下次一起吃饭，后来真的成了老友。']), tone: 'good' };
    }, 4),
    ev('friend_lost', 25, 88, function (l) { return l.age >= 30; }, function (l) {
      addStat(l, 'happy', -4); addStat(l, 'social', -2);
      return { text: '一个老朋友很久没联系了，再听到消息时，是在别人的朋友圈里：他（她）已经不在了。', tone: 'bad' };
    }, 2),
    ev('marriage_trouble', 28, 65, function (l) { return l.flags.married; }, function (l) {
      addStat(l, 'happy', -5);
      return { text: '为钱、为孩子、为一句没接住的话，你们吵得很凶。那晚你睡在了客厅。', tone: 'bad' };
    }, 3),
    ev('kid_born', 25, 42, function (l) { return false; }, function () { return { text: '', tone: 'neutral' }; }, 1),
    ev('job_praise', 20, 55, function (l) { return l.job && !l.retired; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 2); l.wealth += l.country.gdp * 0.3;
      return { text: '你在单位被表扬了一次，还拿到了一笔不多的奖金。回家路上你给家里买了点好吃的。', tone: 'good' };
    }, 3),
    ev('layoff', 25, 58, function (l) { return l.job && !l.retired && l.job.formal; }, function (l) {
      if (l.rng.chance(0.45)) { addStat(l, 'happy', -6); l.wealth -= l.country.gdp * 0.6; l.flags.jobless = 1; return { text: '工厂停产了，你拿到了最后一笔工资。在找工的几个月里，头发白了不少。', tone: 'bad' }; }
      addStat(l, 'happy', -2); return { text: '公司裁了一批人，你在名单之外，但办公室的气氛变了。', tone: 'neutral' };
    }, 2),
    ev('promotion', 26, 58, function (l) { return l.job && !l.retired && l.stats.know > 40; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 2); l.job.mult = l.job.mult * 1.12;
      return { text: '你被提了一级，名片上的头衔长了一点。庆功宴上你喝了不少，回家却有点空落落的。', tone: 'good' };
    }, 3),
    ev('crisis', 12, 85, function (l) { return true; }, function (l) {
      l.wealth = l.wealth * 0.72 - l.country.gdp * 0.2; addStat(l, 'happy', -5); addStat(l, 'health', -1);
      return { text: l.rng.pick(['一场经济危机席卷而来，货币贬值，物价飞涨，你的积蓄缩水了不少。', '滞胀来了，工作难找，生意难做。', '金融危机让很多人一夜之间失去了房子和投资。']), tone: 'bad', ref: '参考：过去半个世纪，全球多次经历周期性的经济衰退与金融危机' };
    }, 3),
    ev('inflation', 18, 85, function (l) { return true; }, function (l) {
      l.wealth -= l.country.gdp * 0.18; addStat(l, 'happy', -2);
      return { text: '这一年物价涨得厉害，同样的钱能买回的东西少了一截。你开始学着记起账来。', tone: 'neutral' };
    }, 3),
    ev('invest_gain', 28, 60, function (l) { return l.wealth > l.country.gdp * 2 && l.rng.chance(0.6); }, function (l) {
      var g = l.country.gdp * l.rng.range(0.4, 1.5); l.wealth += g; addStat(l, 'happy', 4);
      return { text: '你早年买的一点股票（或者基金、房子）涨了不少，账面上多了' + fmtMoney(g, l.cur) + '。', tone: 'good' };
    }, 2),
    ev('invest_loss', 28, 70, function (l) { return l.wealth > l.country.gdp * 1.5; }, function (l) {
      var loss = Math.min(l.wealth * 0.3, l.country.gdp * l.rng.range(0.6, 2)); l.wealth -= loss; addStat(l, 'happy', -4);
      return { text: '听信了朋友的“内部消息”，你把一大笔钱投了进去，结果亏了' + fmtMoney(loss, l.cur) + '。', tone: 'bad' };
    }, 2),
    ev('scam', 20, 75, function (l) { return l.wealth > l.country.gdp * 0.8; }, function (l) {
      var loss = Math.min(l.wealth * 0.25, l.country.gdp * 1.1); l.wealth -= loss; addStat(l, 'happy', -4);
      return { text: '一个自称能帮你“钱生钱”的人拿走了你的' + fmtMoney(loss, l.cur) + '，从此电话再也打不通。', tone: 'bad' };
    }, 1),
    ev('travel', 20, 66, function (l) { return l.income > l.country.gdp * 0.9; }, function (l) {
      l.wealth -= l.country.gdp * 0.4; addStat(l, 'happy', 6); addStat(l, 'know', 2);
      return { text: '你攒钱去了一个没去过的地方。站在陌生的街上，你忽然明白世界比想象的大得多。', tone: 'good' };
    }, 2),
    ev('sport_injury', 12, 45, function (l) { return l.flags.interest === '运动' || l.stats.health > 60; }, function (l) {
      addStat(l, 'health', -5); addStat(l, 'happy', -1);
      return { text: '一次运动时扭伤了脚踝（或者拉伤了肌肉），歇了好些天才好利索。', tone: 'bad' };
    }, 2),
    ev('eye_strain', 14, 50, function () { return true; }, function (l) {
      addStat(l, 'health', -1); l.wealth -= l.country.gdp * 0.06;
      return { text: '你看东西开始有点模糊，配了人生第一副眼镜。', tone: 'neutral' };
    }, 1),
    ev('smoke_drink', 18, 55, function (l) { return l.country.gdp > 1500; }, function (l) {
      addStat(l, 'health', -2); addStat(l, 'social', 1);
      return { text: l.rng.pick(['你学会了在饭局上敬酒，烟也抽得勤了。', '应酬成了常态，深夜的路边摊上总坐着你和同事。']), tone: 'neutral' };
    }, 3),
    ev('lonely', 25, 88, function () { return true; }, function (l) {
      addStat(l, 'happy', -4); addStat(l, 'social', -2);
      return { text: '有一阵子你觉得自己谁也不认识，手机翻遍了也找不到一个能说话的人。周末的屋子特别安静。', tone: 'bad' };
    }, 3),
    ev('talk_heal', 15, 88, function (l) { return l.stats.happy < 50; }, function (l) {
      addStat(l, 'happy', 6); addStat(l, 'social', 3);
      return { text: l.rng.pick(['你给远方的朋友打了个很长的电话，说着说着就笑了。', '家人察觉到你的情绪，陪你吃了顿饭，说“别硬扛”。', '你去了一趟公园，看别人下棋、跳舞，心里那团东西慢慢散了些。']), tone: 'good' };
    }, 4),
    ev('parent_death', 25, 75, function (l) { return l.age >= 30 && l.age < (58 + l.rng.int(0, 8)); }, function (l) {
      addStat(l, 'happy', -8); addStat(l, 'social', -2); l.flags.parentGone = true;
      return { text: '父母中的一位离开了。葬礼那天来了很多人，你跪在地上磕头，才真正明白“子欲养而亲不待”。', tone: 'bad' };
    }, 1),
    ev('kids_grow', 40, 70, function (l) { return l.flags.kids > 0; }, function (l) {
      addStat(l, 'happy', 4);
      return { text: l.rng.pick(['孩子打来电话，说在学校得了奖，或者在单位被领导表扬了。', '孩子离家去外地读书、工作，屋子忽然空了。', '孩子第一次给你买了件礼物，虽然不合身，你却一直穿着。']), tone: 'good' };
    }, 4),
    ev('warm_old', 60, 95, function () { return true; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 2);
      return { text: l.rng.pick(['傍晚，你和邻居坐在门口聊天，太阳慢慢落下去。', '孙辈（或者亲戚家的孩子）来看你，屋子一下子热闹起来。', '你翻出旧相册，认出了年轻时的自己。']), tone: 'good' };
    }, 5),
    ev('fall', 68, 95, function () { return true; }, function (l) {
      addStat(l, 'health', -7); addStat(l, 'happy', -3); l.wealth -= l.country.gdp * 0.3;
      return { text: '你在浴室里滑了一跤，髋骨疼了好几个月。从那以后，走路离不开一根拐杖。', tone: 'bad' };
    }, 2),
    ev('new_baby_late', 45, 55, function (l) { return l.flags.married && l.flags.kids > 0 && l.rng.chance(0.25); }, function (l) {
      l.flags.kids++; addStat(l, 'happy', 5); addStat(l, 'health', -3);
      return { text: '家里又迎来了一个新生命。也许是个意外，但抱着孩子的时候，你还是笑了出来。', tone: 'good' };
    }, 1),
    ev('war_evt', 16, 60, function (l) { return l.country.conflict >= 0.5 && l.flags.stayedInWar; }, function (l) {
      addStat(l, 'health', -6); addStat(l, 'happy', -6); l.wealth = l.wealth * 0.5;
      return { text: '炮火让街区和集市都成了废墟。你排了几个小时的队，才领到一点面粉和饮用水。', tone: 'bad' };
    }, 3),
    ev('ai_replaced', 28, 55, function (l) { return l.age >= 30 && !l.flags.aiSkill && l.job && !l.retired; }, function (l) {
      addStat(l, 'happy', -6); l.incomeFactor = 0.85;
      return { text: '你做了多年的那份工作，被一套系统几分钟就做完了。人事让你“回去等通知”。', tone: 'bad' };
    }, 1),
    ev('new_skill', 25, 70, function () { return true; }, function (l) {
      addStat(l, 'know', 4); addStat(l, 'happy', 2);
      return { text: '你学会了' + l.rng.pick(['做一道拿手菜', '用新的软件', '骑摩托', '一门简单的外语', '修家里的电器', '拍短视频'] ) + '。人到了几岁，都还是能学会新东西的。', tone: 'good' };
    }, 4),
    ev('community', 25, 88, function () { return true; }, function (l) {
      addStat(l, 'social', 3); addStat(l, 'happy', 2);
      return { text: '你参加了社区（村子、教会、街坊）里的一次活动，帮了不少忙，也被不少人记住。', tone: 'good' };
    }, 3),
    ev('weather_flood', 10, 80, function (l) { return hasTrait(l, 'd'); }, function (l) {
      addStat(l, 'health', -2); l.wealth -= l.country.gdp * 0.3;
      return { text: '一场突如其来的暴雨把庄稼（或者街道）淹了。人们站在雨里，谁也没说话。', tone: 'bad' };
    }, 2),
    ev('quiet_year', 10, 95, function () { return true; }, function (l) {
      addStat(l, 'happy', 2);
      return { text: l.rng.pick(['这一年没什么大事，日子像水一样流过去。', '你把家里的墙重新粉刷了一遍，看着舒服多了。', '一年过去了，你比去年多了一点耐心。']), tone: 'neutral' };
    }, 5),
    ev('reflection', 30, 90, function () { return true; }, function (l) {
      addStat(l, 'happy', 2); addStat(l, 'know', 1);
      return { text: l.rng.pick(['你开始想：如果当年换一个选择，现在会是什么样子？', '有天夜里你忽然醒来，听着窗外的雨声，觉得人生过得真快。', '你说不清这一生算不算好，但睁眼还在呼吸，就先这么过。']), tone: 'neutral' };
    }, 4)
  ];


  /* ---------- 中国人生 · 随机事件 ---------- */
  EVENTS.push(
    ev('cn_chunyun', 18, 68, function (l) { return l.world === 'china' && l.flags.careerStart && !l.retired; }, function (l) {
      l.wealth -= baseGdp(l) * 0.06; addStat(l, 'happy', 3); addStat(l, 'social', 2);
      return { text: '春运抢票，你定了五个闹钟才抢到一张站票。挤在车厢里摇晃一夜，推开家门时，妈妈已经煮好了饺子。', tone: 'good' };
    }, 3),
    ev('cn_relative', 20, 55, function (l) { return l.world === 'china'; }, function (l) {
      if (l.rng.chance(0.55)) { addStat(l, 'happy', -2); addStat(l, 'social', -1); return { text: '过年饭桌上，亲戚问你工资多少、对象呢、什么时候买房。你笑了笑，低头夹菜。', tone: 'neutral' }; }
      addStat(l, 'social', 2); addStat(l, 'happy', 1); return { text: '亲戚家孩子结婚（升学），你随了份子钱，也吃上了一顿热闹的酒席。', tone: 'neutral' };
    }, 3),
    ev('cn_leftbehind', 5, 15, function (l) { return l.world === 'china' && l.flags.leftBehind; }, function (l) {
      addStat(l, 'happy', -4); addStat(l, 'social', -2);
      return { text: '爸妈又去外地打工了，一年只能回来一次。你跟着爷爷奶奶生活，电话里总说“我挺好的”。', tone: 'bad' };
    }, 3),
    ev('cn_mock', 16, 18, function (l) { return l.world === 'china' && l.flags.inSchool && l.eduLevel === '高中'; }, function (l) {
      addStat(l, 'know', 2); addStat(l, 'health', -2); addStat(l, 'happy', -1);
      return { text: '高三的桌上堆满了卷子，倒计时牌每天撕掉一页。你在誓师大会上喊得嗓子都哑了。', tone: 'neutral' };
    }, 3),
    ev('cn_pressure', 25, 38, function (l) { return l.world === 'china' && !l.flags.married; }, function (l) {
      addStat(l, 'happy', -3);
      return { text: '妈妈又发来了一条链接：《三十岁还没结婚的人后来都怎样了》。你假装没看见。', tone: 'neutral' };
    }, 2),
    ev('cn_bonus', 24, 55, function (l) { return l.world === 'china' && l.job && !l.retired && l.job.formal; }, function (l) {
      l.wealth += baseGdp(l) * 0.35; addStat(l, 'happy', 3);
      return { text: '年底发了年终奖，虽然比去年缩水，但还是要给爸妈包个红包。', tone: 'good' };
    }, 4),
    ev('cn_friend_marry', 24, 45, function (l) { return l.world === 'china' && l.flags.careerStart; }, function (l) {
      l.wealth -= baseGdp(l) * 0.08; addStat(l, 'social', 2);
      return { text: '大学室友（发小）结婚了，你随了份子，在婚礼上被灌了不少酒，忽然有点想念二十岁。', tone: 'neutral' };
    }, 3),
    ev('cn_city_walk', 22, 65, function (l) { return l.world === 'china' && l.family.urban; }, function (l) {
      addStat(l, 'happy', 2); addStat(l, 'health', 1);
      return { text: '晚饭后你在小区里散步，广场舞音乐响彻半条街，便利店的灯还亮着。', tone: 'neutral' };
    }, 3),
    ev('cn_house_repair', 30, 65, function (l) { return l.world === 'china' && l.flags.ownedHouse; }, function (l) {
      l.wealth -= baseGdp(l) * 0.15;
      return { text: '家里的水管（电梯、屋顶）出问题，物业费又涨了。你跑了好几趟物业。', tone: 'neutral' };
    }, 2),
    ev('cn_med_insurance', 20, 85, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'health', -2); l.wealth -= baseGdp(l) * 0.1;
      return { text: '你去了趟医院，排队、挂号、做检查，医保报销了一部分，剩下的自己掏。', tone: 'neutral' };
    }, 3),
    ev('cn_parents_call', 22, 70, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 1);
      return { text: '妈妈打来电话，问你吃饭了没有、天冷记得加衣服。你敷衍地应着，挂了电话却有点想家。', tone: 'good' };
    }, 4),
    ev('cn_ai_news', 20, 58, function (l) { return l.world === 'china' && l.birthYear + l.age >= 2023; }, function (l) {
      addStat(l, 'know', 2);
      return { text: '今年AI大模型火爆全网，同事都在讨论会不会被AI取代。你收藏了一堆教程，还没看完。', tone: 'neutral' };
    }, 3),
    ev('cn_gaokao_news', 30, 60, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 1);
      return { text: '高考放榜的日子又到了，你想起自己当年查分数时发抖的手，那些数字如今已经很遥远。', tone: 'neutral' };
    }, 2)
  );


  /* ---------- 中国人生 · 扩充事件（喜乐与难处） ---------- */
  EVENTS.push(
    ev('cn_raise', 24, 55, function (l) { return l.world === 'china' && l.job && !l.retired; }, function (l) {
      l.incomeBoost = (l.incomeBoost || 1) * 1.06; addStat(l, 'happy', 4);
      return { text: '今年涨了一点工资。你在家庭群里发了个红包，晚上给自己加了道菜。', tone: 'good' };
    }, 3),
    ev('cn_prize', 18, 65, function (l) { return l.world === 'china'; }, function (l) {
      var w = baseGdp(l) * l.rng.range(0.1, 0.5); l.wealth += w; addStat(l, 'happy', 5);
      return { text: '公司年会（集市抽奖）你抽中了奖，折现' + fmtMoney(w, l.cur) + '。不算大钱，乐了一整周。', tone: 'good' };
    }, 2),
    ev('cn_demolition', 20, 70, function (l) { return l.world === 'china' && (l.placeType === '县城' || l.placeType === '乡镇/农村' || l.placeType === '地级市') && l.rng.chance(0.08); }, function (l) {
      var w = baseGdp(l) * l.rng.range(2, 5); l.wealth += w; addStat(l, 'happy', 8); milestone(l, '老家拆迁分到补偿');
      return { text: '老家的老屋（几亩地）被纳入拆迁（征地）范围，家里分到了一笔补偿款和安置房指标。', tone: 'good', ref: '参考：各地征地拆迁补偿标准不同，以当地公告为准' };
    }, 1),
    ev('cn_kid_good', 42, 62, function (l) { return l.world === 'china' && l.flags.kids > 0; }, function (l) {
      addStat(l, 'happy', 6); addStat(l, 'social', 3);
      return { text: '孩子拿回来一张奖状（录取通知书），你拍照发了朋友圈，配文只写了两个字：“骄傲。”', tone: 'good' };
    }, 3),
    ev('cn_old_friend', 38, 78, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 5); addStat(l, 'social', 4);
      return { text: '多年不见的老同学（老战友）约你吃饭。你们从当年聊到现在，酒没喝多少，话停不下来。', tone: 'good' };
    }, 3),
    ev('cn_hobby_joy', 45, 85, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'health', 2); addStat(l, 'social', 2);
      return { text: l.rng.pick(['你迷上了钓鱼（种花、下棋），一坐就是一下午，心里特别静。', '你加入了小区合唱团（广场舞队），每天傍晚准时出现在广场上。', '你开始在阳台种菜，小番茄结了一茬又一茬。']), tone: 'good' };
    }, 4),
    ev('cn_pet', 25, 72, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 2);
      return { text: '你养了一只猫（狗）。它每天在门口等你下班，把日子过得软乎乎的。', tone: 'good' };
    }, 1),
    ev('cn_volunteer', 18, 70, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 3); addStat(l, 'know', 1);
      return { text: '你参加了社区志愿（无偿献血、救灾捐物）。没得到什么回报，心里却暖烘烘的。', tone: 'good' };
    }, 2),
    ev('cn_pension_up', 60, 95, function (l) { return l.world === 'china'; }, function (l) {
      l.incomeBoost = (l.incomeBoost || 1) * 1.03; addStat(l, 'happy', 3);
      return { text: '养老金又涨了一点。你在菜市场多买了半斤排骨，说国家还记着咱。', tone: 'good' };
    }, 2),
    ev('cn_cert', 25, 50, function (l) { return l.world === 'china' && l.job && !l.retired; }, function (l) {
      addStat(l, 'know', 4); addStat(l, 'happy', 3); l.job.mult = l.job.mult * 1.05;
      return { text: '你利用业余时间考下了一本证书（职称）。同事说你是“卷王”，你笑了笑。', tone: 'good' };
    }, 2),
    ev('cn_overtime', 22, 45, function (l) { return l.world === 'china' && l.job && !l.retired && l.job.formal; }, function (l) {
      addStat(l, 'health', -3); addStat(l, 'happy', -3);
      return { text: '项目上线前连着加班到深夜，末班地铁上你靠着玻璃睡着了。', tone: 'bad' };
    }, 4),
    ev('cn_commute', 22, 45, function (l) { return l.world === 'china' && (l.placeType === '一线城市' || l.placeType === '省会/新一线'); }, function (l) {
      addStat(l, 'health', -2); addStat(l, 'happy', -2);
      return { text: '每天通勤来回两三个小时，早高峰的地铁把你挤成了照片。', tone: 'neutral' };
    }, 3),
    ev('cn_rent', 20, 35, function (l) { return l.world === 'china' && !l.flags.ownedHouse && l.flags.careerStart; }, function (l) {
      l.wealth -= baseGdp(l) * 0.35; addStat(l, 'happy', -3);
      return { text: '房东说要涨房租。你打包了十几个纸箱，周末搬了一次家。', tone: 'bad' };
    }, 3),
    ev('cn_layoff2', 28, 52, function (l) { return l.world === 'china' && l.job && !l.retired && l.job.formal && !l.flags.publicJob; }, function (l) {
      if (l.rng.chance(0.4)) {
        l.wealth += baseGdp(l) * 0.5; l.flags.jobless = 1; l.flags.layoffYear = l.age; l.incomeFactor = 0.82; addStat(l, 'happy', -6); addStat(l, 'health', -2);
        return { text: '公司“组织优化”，你领了赔偿金离开。投出去的简历石沉大海，你开始跑起了网约车。', tone: 'bad' };
      }
      addStat(l, 'happy', -2);
      return { text: '公司裁了一批同事，气氛很压抑。你庆幸自己暂时安全，又有点兔死狐悲。', tone: 'neutral' };
    }, 2),
    ev('cn_arrears', 20, 55, function (l) { return l.world === 'china' && l.job && !l.retired && !l.job.formal; }, function (l) {
      l.wealth -= baseGdp(l) * 0.4; addStat(l, 'happy', -4);
      if (l.rng.chance(0.45)) return { text: '包工头（老板）拖了两个月工钱。你和工友去找劳动监察，终于把辛苦钱要了回来。', tone: 'neutral', ref: '提示：欠薪可拨打 12333 或向当地劳动保障监察部门投诉' };
      return { text: '干了两个月，老板跑路了，工钱没结清。你蹲在路边抽了根烟。', tone: 'bad' };
    }, 2),
    ev('cn_checkup', 28, 55, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', -2); l.flags.healthCheck = true;
      return { text: '体检报告上出现了“结节（脂肪肝、血压偏高）”几个字。你上网查了一晚上，越查越慌。', tone: 'neutral', ref: '提示：体检异常请到正规医院复查，不必过度焦虑' };
    }, 2),
    ev('cn_chronic', 42, 72, function (l) { return l.world === 'china' && !l.flags.chronic; }, function (l) {
      l.flags.chronic = true; l.flags.hospitalYear = l.age; addStat(l, 'health', -4); addStat(l, 'happy', -2);
      return { text: '医生确诊了高血压（糖尿病）。从此药盒摆在了饭桌上，甜的、咸的都得少吃。', tone: 'bad' };
    }, 1),
    ev('cn_parent_hosp', 30, 60, function (l) { return l.world === 'china'; }, function (l) {
      l.wealth -= baseGdp(l) * 0.6; addStat(l, 'happy', -4); addStat(l, 'social', 1);
      l.flags.hospitalYear = l.age;
      return { text: '父亲（母亲）住院做了手术。你在医院走廊的椅子上守了两夜，第一次发现他们真的老了。', tone: 'bad' };
    }, 2),
    ev('cn_kid_slump', 36, 54, function (l) { return l.world === 'china' && l.flags.kids > 0; }, function (l) {
      addStat(l, 'happy', -3);
      return { text: '孩子的成绩单不太好看。你忍住了没发火，想起自己当年也不爱听这些话。', tone: 'neutral' };
    }, 3),
    ev('cn_relative_money', 25, 58, function (l) { return l.world === 'china'; }, function (l) {
      if (l.rng.chance(0.5)) { l.wealth -= baseGdp(l) * 0.5; addStat(l, 'happy', -2); return { text: '亲戚上门借钱，说周转两个月。你借了，后来再也没好意思提。', tone: 'neutral' }; }
      addStat(l, 'social', 1); return { text: '亲戚来借钱，你咬咬牙拒绝了。挂掉电话，心里堵了半天。', tone: 'neutral' };
    }, 2),
    ev('cn_peers', 28, 50, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', -2);
      return { text: '同学聚会上，有人晒车晒房晒娃，有人闷头喝酒。你忽然发现，大家走的路已经很不一样了。', tone: 'neutral' };
    }, 2),
    ev('cn_anti_fraud', 22, 78, function (l) { return l.world === 'china'; }, function (l) {
      if (l.rng.chance(0.55)) { addStat(l, 'happy', 2); return { text: '一个陌生电话说你涉嫌“违规贷款”。你想起社区的反诈宣传，直接挂断并举报了。', tone: 'good', ref: '提示：全国反诈专线 96110；未知链接不点击，转账前多核实' }; }
      l.wealth -= baseGdp(l) * 0.8; addStat(l, 'happy', -5);
      return { text: '“冒充客服”的一通电话骗走了你卡里的钱。报警、做笔录，追回的希望渺茫。', tone: 'bad', ref: '提示：全国反诈专线 96110；被骗后请立即拨打 110 止付' };
    }, 2),
    ev('cn_fund_loss', 25, 62, function (l) { return l.world === 'china' && l.wealth > baseGdp(l) * 0.8; }, function (l) {
      var loss = Math.min(l.wealth * 0.2, baseGdp(l) * 0.9); l.wealth -= loss; addStat(l, 'happy', -3);
      return { text: '听同事推荐买的基金（股票）一路绿到没眼看，你亏了' + fmtMoney(loss, l.cur) + '，从此只敢存定期。', tone: 'bad' };
    }, 2),
    ev('cn_supplement', 60, 85, function (l) { return l.world === 'china'; }, function (l) {
      if (l.rng.chance(0.5)) { l.wealth -= baseGdp(l) * 0.5; addStat(l, 'happy', -2); return { text: '你听信了“专家讲座”买了上万块保健品。孩子知道后没责备你，只是默默查了产品批号，陪你去退。', tone: 'neutral', ref: '提示：老年人购买保健品请核对“蓝帽子”标识，谨防夸大宣传' }; }
      addStat(l, 'happy', 2); return { text: '小区里来推销“包治百病”的保健品，你听得直摇头，还劝住了邻居大妈。', tone: 'good' };
    }, 2),
    ev('cn_empty_nest', 55, 85, function (l) { return l.world === 'china' && l.flags.kids > 0; }, function (l) {
      addStat(l, 'happy', -3); addStat(l, 'social', -2);
      return { text: '孩子在外地工作，今年过年没抢到票。你和老伴做了两个菜，对着电视吃完了年夜饭。', tone: 'neutral' };
    }, 3),
    ev('cn_square', 58, 88, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 3); addStat(l, 'health', 1);
      return { text: '傍晚的广场上音乐响起。你跟着人群跳了起来，出了一身汗，认识了好几个新姐妹（老伙计）。', tone: 'good' };
    }, 3),
    ev('cn_gig_rain', 20, 50, function (l) { return l.world === 'china' && l.job && l.job.tag === 'rider'; }, function (l) {
      l.wealth += baseGdp(l) * 0.05; addStat(l, 'health', -3); addStat(l, 'happy', -2);
      return { text: '雨下得很大，订单却翻倍。你披着雨衣跑了十四个小时，超时了两单，被扣了钱。', tone: 'bad' };
    }, 3),
    ev('cn_shop_slow', 22, 58, function (l) { return l.world === 'china' && (l.job && (l.job.tag === 'shop' || l.flags.business)); }, function (l) {
      l.wealth -= baseGdp(l) * 0.4; addStat(l, 'happy', -3);
      return { text: '淡季来了，店里一天进不了几个客人。你坐在柜台后面刷手机，算计着这个月的房租。', tone: 'bad' };
    }, 3),
    ev('cn_factory_pain', 20, 55, function (l) { return l.world === 'china' && l.job && (l.job.tag === 'factory' || l.job.tag === 'care'); }, function (l) {
      addStat(l, 'health', -4); l.wealth -= baseGdp(l) * 0.2;
      return { text: '常年弯腰低头（久站、搬重物），你的腰（颈椎、膝盖）落下了职业病，阴雨天就疼。', tone: 'bad', ref: '提示：职业病可申请工伤认定，咨询 12333' };
    }, 2),
    ev('cn_tea_gift', 20, 45, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', -1); l.wealth -= baseGdp(l) * 0.08;
      return { text: '这个月红色炸弹（份子钱）来了三份，你的工资还没捂热就去了一小半。', tone: 'neutral' };
    }, 3),
    ev('cn_weather_south', 10, 80, function (l) { return l.world === 'china' && l.province && (l.province.region2 === '南部' || l.province.region2 === '东部'); }, function (l) {
      addStat(l, 'happy', -1); l.wealth -= baseGdp(l) * 0.08;
      return { text: l.rng.pick(['台风来了，航班取消，阳台上的花盆被吹倒了一地。', '梅雨季到了，墙上地上全是水珠，衣服晾了一周都没干。']), tone: 'neutral' };
    }, 3),
    ev('cn_weather_north', 10, 80, function (l) { return l.world === 'china' && l.province && (l.province.region2 === '北部' || l.province.region2 === '东北部' || l.province.region2 === '西部'); }, function (l) {
      addStat(l, 'health', -1);
      return { text: l.rng.pick(['暖气来了，屋里穿短袖，屋外零下十几度。你在门口哈出一口白气。', '沙尘（雾霾）天，天空黄蒙蒙的。你出门戴上了口罩，能见度不足五十米。']), tone: 'neutral' };
    }, 3),
    ev('cn_northeast', 20, 60, function (l) { return l.world === 'china' && l.province && l.province.region2 === '东北部'; }, function (l) {
      if (l.rng.chance(0.5)) { l.happy = clamp(l.stats.happy + 3, 0, 100); addStat(l, 'happy', 3); return { text: '北方的冬天，屋里热炕头，桌上酸菜炖粉条。老同学叫你“整两口”，你笑着摆手。', tone: 'good' }; }
      addStat(l, 'happy', -2); return { text: '又有人收拾行李去了外地。街上的年轻人越来越少，老厂房安静地立在那里。', tone: 'neutral' };
    }, 3)
  );


  EVENTS.push(
    ev('cn_college_life', 19, 22, function (l) { return l.world === 'china' && l.flags.inSchool && l.flags.uni; }, function (l) {
      if (l.rng.chance(0.5)) { return { text: pickText(l, ['你参加了社团招新，稀里糊涂进了辩论社（吉他社、志愿者协会）。', '你竞选班委失败，却因此认识了不少人。', '你第一次拿到奖学金，请室友去吃了顿火锅。']), tone: 'good' }; }
      return { text: pickText(l, ['你翘了一节水课，去操场晒太阳，心里有点慌又有点痛快。', '你为了赶期末论文熬到凌晨三点，第二天顶着黑眼圈去考试。']), tone: 'neutral' };
    }, 3),
    ev('cn_wedding', 20, 45, function (l) { return l.world === 'china' && l.flags.married && l.marriedAge != null && l.age - l.marriedAge <= 1; }, function (l) {
      addStat(l, 'happy', 3); l.flags.weddingYear = l.age;
      return { text: '你们办了婚礼（领了证），摆了十几桌。敬酒敬到腿软，收的份子钱刚好抵了酒席钱。', tone: 'good' };
    }, 1),
    ev('cn_newborn', 25, 42, function (l) { return l.world === 'china' && l.flags.kids > 0 && l.flags.newbornYear != null && l.age - l.flags.newbornYear <= 1; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'health', -2);
      return { text: '孩子满月了。你学会了半夜迷迷糊糊地冲奶粉、换尿布，黑眼圈重得像熊猫。', tone: 'good' };
    }, 1),
    ev('cn_moved', 27, 45, function (l) { return l.world === 'china' && l.flags.ownedHouse && l.flags.houseYear != null && l.age - l.flags.houseYear <= 1; }, function (l) {
      addStat(l, 'happy', 3);
      return { text: '新房装修完，你们搬了进去。第一晚你躺在地板（新床）上，看着天花板傻笑。', tone: 'good' };
    }, 1),
    ev('cn_graduation', 21, 24, function (l) { return l.world === 'china' && l.age >= 21 && l.age <= 24 && (l.eduLevel === '大学' || l.eduLevel === '大专'); }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 2);
      return { text: '毕业照定格在图书馆前。散伙饭上有人哭了，有人笑着说“江湖再见”。', tone: 'good' };
    }, 1),
    ev('cn_first_pay', 18, 26, function (l) { return l.world === 'china' && l.flags.careerStart && l.income > 0; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 2); l.wealth -= baseGdp(l) * 0.15;
      return { text: '你领到了第一份工资，给爸爸买了件衬衫、给妈妈转了红包。他们嘴上说“乱花钱”，笑得合不拢嘴。', tone: 'good' };
    }, 1),
    ev('cn_reunion_dinner', 18, 75, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 4); addStat(l, 'social', 3);
      return { text: '过年（中秋、国庆）一家人难得凑齐，桌上摆满了菜。长辈发红包，小辈抢着看春晚（赏月）。', tone: 'good' };
    }, 4),
    ev('cn_peace', 25, 65, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'health', 1);
      return { text: pickText(l, ['周末你睡到自然醒，去菜市场买了新鲜的菜，给家人做了一顿好吃的。', '傍晚一家人沿着河边散步，风很舒服，谁也没提成绩和工资。', '你养的那盆花开了，你拍了张照片存进手机。']), tone: 'good' };
    }, 4),
    ev('cn_check_ok', 26, 60, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 2);
      return { text: '体检报告出来了，各项指标都还正常。你决定今年少熬几次夜。', tone: 'good' };
    }, 2),
    ev('cn_old_photo', 60, 92, function (l) { return l.world === 'china'; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 1);
      return { text: '你整理旧物，翻出了年轻时的照片和信。那个人（那些事）好像就在昨天，你笑了笑，又小心地收好。', tone: 'good' };
    }, 2),
    ev('cn_golden_wedding', 55, 92, function (l) { return l.world === 'china' && l.flags.married && l.marriedAge != null && l.age - l.marriedAge >= 30; }, function (l) {
      addStat(l, 'happy', 5); addStat(l, 'social', 2);
      return { text: '你们结婚满三十（四十）年了。孩子们说要办一桌，你们摆摆手，却悄悄换上了新衣服。', tone: 'good' };
    }, 1),
    ev('cn_blue_event', 18, 45, function (l) { return l.world === 'china' && l.stats.happy < 38; }, function (l) {
      addStat(l, 'happy', 3); addStat(l, 'social', 1);
      return { text: '有一阵子你什么都不想干。朋友（家人）拉你出去吃了顿饭，说“有难处就讲，别一个人扛”。你点点头，心里松了一点。', tone: 'good', ref: '提示：全国统一心理援助热线 12356，24 小时有人倾听' };
    }, 2)
  );

  /* ---------- 中国人生 · 时代事件（按公历年份触发） ---------- */
  function chinaEraBeat(life) {
    if (life.world !== 'china') return null;
    var y = calYear(life), age = life.age, gdp = baseGdp(life), rng = life.rng;
    if (y === 1998 && age >= 4 && age <= 20 && life.family.tier !== '富裕' && life.family.tier !== '中产' && rng.chance(0.55)) {
      life.family.wealth *= 0.7;
      life.stats.happy = clamp(life.stats.happy - 3, 0, 100);
      return { type: 'text', age: age, tone: 'bad', text: '这一年，国企改革进入深水区，父母所在的厂子减产、下岗分流。家里的收入一下子少了。', ref: '参考：1998 年前后国有企业改革与下岗分流' };
    }
    if (y === 2003 && age >= 3 && age <= 22 && rng.chance(0.7)) {
      life.stats.happy = clamp(life.stats.happy - 2, 0, 100);
      return { type: 'text', age: age, tone: 'neutral', text: '非典来了。学校停课，村口和小区门口设了检查站，到处都在抢板蓝根和醋。', ref: '参考：2003 年非典疫情' };
    }
    if (y === 2008 && age >= 2 && age <= 60) {
      life.stats.happy = clamp(life.stats.happy + 4, 0, 100);
      var quake = (life.province && life.province.region2 === '西部') && rng.chance(0.3);
      if (quake) { life.stats.happy = clamp(life.stats.happy - 3, 0, 100); return { type: 'text', age: age, tone: 'neutral', text: '一场大地震的新闻画面让全家人沉默了很久，随后便是奥运会的圣火。这一年悲喜交加。', ref: '参考：2008 年大地震与奥运会' }; }
      return { type: 'text', age: age, tone: 'good', text: '奥运会在万众期待中开幕了。你守在电视机前看烟花，大街小巷都飘着红旗。', ref: '参考：2008 年奥运会' };
    }
    if (y >= 2012 && y <= 2014 && age >= 6 && age <= 50 && rng.chance(0.35)) {
      life.stats.know = clamp(life.stats.know + 1, 0, 100);
      return { type: 'text', age: age, tone: 'good', text: '智能手机和微信普及了。人们开始用手机抢红包、刷朋友圈，世界变快了。', ref: '参考：2012-2014 年移动互联网普及' };
    }
    if (y === 2015 && age >= 20 && age <= 65 && rng.chance(0.7)) {
      if (life.wealth > gdp * 1.5 && rng.chance(0.5)) { life.wealth *= 0.85; life.stats.happy = clamp(life.stats.happy - 3, 0, 100); return { type: 'text', age: age, tone: 'bad', text: '2015 年股市大起大落，你的账户绿了一大片，最后割肉离场。', ref: '参考：2015 年中国股市异常波动' }; }
      life.stats.happy = clamp(life.stats.happy + 2, 0, 100);
      return { type: 'text', age: age, tone: 'neutral', text: '身边人人都在谈论股票和房价，你有点心动，又有点害怕。', ref: '参考：2015 年股市与楼市' };
    }
    if (y === 2016 && age >= 20 && age <= 65 && rng.chance(0.6)) {
      if (life.flags.ownedHouse) { life.wealth += gdp * 3; return { type: 'text', age: age, tone: 'good', text: '棚改货币化和去库存让房价翻了一倍，你早年买的房子账面涨了不少。', ref: '参考：2016 年前后房价上涨' }; }
      return { type: 'text', age: age, tone: 'bad', text: '房价又涨了一截，你算着首付，觉得离买房的梦又远了一点。', ref: '参考：2016 年前后房价上涨' };
    }
    if (y === 2020 && age >= 3 && age <= 90 && rng.chance(0.8)) {
      life.stats.happy = clamp(life.stats.happy - 3, 0, 100);
      if (age >= 6 && age <= 22 && life.flags.inSchool) return { type: 'text', age: age, tone: 'neutral', text: '疫情来了，寒假一再延长，你在家上网课、打卡、做核酸。', ref: '参考：2020 年新冠疫情' };
      return { type: 'text', age: age, tone: 'neutral', text: '新冠疫情爆发，街上冷清下来，口罩、消毒液和每日病例数字成了日常。', ref: '参考：2020 年新冠疫情' };
    }
    if (y === 2021 && age >= 3 && age <= 90 && rng.chance(0.6)) {
      if (life.flags.kids > 0 && rng.chance(0.4)) { life.wealth -= gdp * 0.2; return { type: 'text', age: age, tone: 'neutral', text: '“双减”政策落地，孩子的补习班停了，你一边松了口气，一边又有些焦虑。', ref: '参考：2021 年“双减”政策' }; }
      return { type: 'text', age: age, tone: 'neutral', text: '疫情反复，出行要查健康码，生活像被按下了暂停键。', ref: '参考：2021 年疫情与防控' };
    }
    if (y === 2022 && age >= 3 && age <= 95 && rng.chance(0.6)) {
      life.stats.happy = clamp(life.stats.happy - 2, 0, 100);
      return { type: 'text', age: age, tone: 'neutral', text: '这一年，做核酸成了日常，年末健康码和行程码终于走进了历史。', ref: '参考：2022 年疫情防控调整' };
    }
    if (y === 2023 && age >= 15 && age <= 70 && rng.chance(0.55)) {
      life.stats.know = clamp(life.stats.know + 2, 0, 100);
      return { type: 'text', age: age, tone: 'neutral', text: 'ChatGPT 和国产大模型火了。有人说这是第四次工业革命，有人开始担心自己的饭碗。', ref: '参考：2023 年生成式 AI 浪潮' };
    }
    if (y === 2024 && age >= 35 && age <= 70 && life.flags.careerStart && rng.chance(0.6)) {
      return { type: 'text', age: age, tone: 'neutral', text: '渐进式延迟退休政策公布。你算了算自己的退休年龄，离那一天好像又远了一点。', ref: '参考：2024 年渐进式延迟退休政策' };
    }
    if (y === 2025 && age >= 18 && age <= 35 && rng.chance(0.4)) {
      return { type: 'text', age: age, tone: 'neutral', text: '就业市场很卷，岗位少、毕业生多。你刷到很多“孔乙己脱不下长衫”的讨论。', ref: '参考：近年青年就业市场状况' };
    }
    return null;
  }

  function rollEvent(life) {
    var rng = life.rng, pool = [];
    for (var i = 0; i < EVENTS.length; i++) {
      var e = EVENTS[i];
      if (life.age < e.min || life.age > e.max) continue;
      var cnt = life.seen[e.id] || 0;
      if (cnt >= e.maxTimes) continue;
      if (e.cond && !e.cond(life)) continue;
      if (e.id === 'crisis' && ((life.birthYear + life.age) % 9 !== 0)) continue;
      if (e.id === 'malaria' && !rng.chance(0.3)) continue;
      pool.push(e);
    }
    if (!pool.length) return null;
    // 偏向刚进入年龄段的较短事件与不重复事件
    var evp = rng.pick(pool);
    life.seen[evp.id] = (life.seen[evp.id] || 0) + 1;
    return evp.run(life, rng);
  }

  /* ---------- 年度切片叙事（保证每年都有内容） ---------- */
  function recentOk(life, text) {
    if (!life._recent) life._recent = [];
    for (var i = 0; i < life._recent.length; i++) if (life._recent[i] === text) return false;
    return true;
  }
  function noteRecent(life, text) {
    if (!life._recent) life._recent = [];
    life._recent.push(text);
    if (life._recent.length > 8) life._recent.shift();
  }
  var DETAILS_CN = [
    '楼下的早餐店换了招牌，豆浆还是两块五一碗。', '小区里的桂花（槐花）开了，一路都是香味。',
    '你刷手机时看到一条老家的新闻，多看了两眼。', '公交（地铁）上你给一位老人让了座。',
    '你把攒了很久的纸箱（旧衣服）卖了，换了几块钱。', '夜里的风很凉，你把窗户关小了一点。',
    '你在菜市场为几毛钱讲价，老板笑着多抓了一把葱。', '手机里弹出老家亲戚发来的语音，你听了两遍。',
    '超市打折，你拎回一大袋米和油。', '路边新开了一家奶茶店，排了好长的队。',
    '你把手机相册往前翻了翻，看到几年前的自己。', '下雨了，你站在屋檐下等了一会儿。',
    '家里的灯泡坏了，你踩着凳子换了新的。', '你开始习惯早睡早起，早上多了一份从容。',
    '朋友圈里有人晒旅行，你点了个赞继续过自己的日子。', '你学会了一道新菜，家人说味道不错。',
    '旧手机卡得厉害，你犹豫着要不要换新的。', '你把去年的账本（账单）翻出来，算了算开销。',
    '公园里的花开得正好，你停下来看了一会儿。', '你给远方的朋友发了句“最近好吗”。',
    '电视里播着熟悉的电视剧（综艺），你靠在沙发上打盹。', '你整理了一遍衣柜，扔掉了好几件旧衣服。',
    '社区的公告栏又换了新通知，你驻足看了看。', '傍晚的晚霞很好看，你拍了一张照片。'
  ];
  var DETAILS_WORLD = [
    '街角的小店换了老板，味道却还是老样子。', '雨季来了，路上到处是水洼。',
    '你把攒下的零钱存进了铁盒。', '邻居家的收音机又在放老歌。',
    '傍晚的风很舒服，你在门口多站了一会儿。', '你翻出旧照片，看了一会儿又收好。',
    '集市上很热闹，你买了一点便宜的水果。', '路边的树开了花，落了一地。'
  ];
  function pickText(life, pool) {
    var rng = life.rng, tries = 0, t;
    do { t = rng.pick(pool); tries++; } while (!recentOk(life, t) && tries < 12);
    noteRecent(life, t);
    if (rng.chance(0.38)) {
      var dp = life.world === 'china' ? DETAILS_CN : DETAILS_WORLD;
      var d = pickDetail(life, dp);
      if (d) t = t + ' ' + d;
    }
    return t;
  }
  function pickDetail(life, pool) {
    var rng = life.rng, tries = 0, d;
    do { d = rng.pick(pool); tries++; } while (!recentOk(life, d) && tries < 10);
    noteRecent(life, d);
    return d;
  }
  function regionFlavor(life) {
    if (life.world !== 'china' || !life.province) return '';
    var r = life.province.region2;
    if (r === '东北部') return '窗外刮着北风，屋里暖气烧得热乎。';
    if (r === '南部') return '空气潮潮的，街边大榕树和凉茶铺很常见。';
    if (r === '西部') return '山里的雾（雨）说来就来，空气里飘着辣椒和花椒的香气。';
    if (r === '北部') return '天干爽，冬天有点冷，宽马路和院落都很敞亮。';
    if (r === '中部') return '小城的节奏不快，街边早点摊的烟火气很足。';
    return '四季分明，雨下得细，日子过得稳。';
  }
  function lifeSlice(life) {
    var age = life.age, rng = life.rng, c = life.country;
    if (age === 0) return null;
    var regionCue = (life.world === 'china' && rng.chance(0.35)) ? ' ' + regionFlavor(life) : '';

    if (age <= 3) {
      var p0 = ['你学会了走路和说完整的句子，一家人围着你看。', '你第一次自己拿勺子吃饭，弄得满脸都是。', '你发了一次烧，大人抱着你连夜去了诊所。', '你在院子里（阳台上）数蚂蚁，时间过得特别慢。', '你会跌跌撞撞地跑了，膝盖上总带着磕出来的青印。', '你第一次开口叫了“爸爸”“妈妈”，他们高兴得录了下来。'];
      return { text: pickText(life, p0), tone: 'neutral' };
    }
    if (age <= 5) {
      var p1 = ['你迷上了动画片，每天守在电视（手机）前。', '你和邻居家的小孩抢玩具，哭了又很快和好。', '大人教你认字、数数，你学得很快。', '你第一次跟着家里去了趟县城（超市、公园），看什么都新鲜。', '你害怕打针，可还是被大人按着打完了疫苗。'];
      return { text: pickText(life, p1), tone: 'neutral' };
    }
    if (life.flags.inSchool && age <= 11) {
      var p2 = ['你戴上了红领巾，在操场上举起右手宣誓。', '你当上了小组长，收作业时特别认真。', '课间十分钟，你和同学在走廊上跳皮筋（追跑打闹）。', '你被老师点名朗读课文，声音有些发抖。', '期末考试你拿了张奖状，妈妈把它贴在墙上。', '放学你值日扫地，锁门时天已经黄了。', '你学骑自行车，摔了两回才学会。', '你开始偷偷看课外书，藏在课本底下。'];
      return { text: pickText(life, p2) + regionCue, tone: 'neutral' };
    }
    if (life.flags.inSchool && age <= 14) {
      var p3 = ['你换到了新班级，开始有了自己的小团体。', '你迷上了打篮球（乒乓球、跑步），课间总要冲去操场。', '青春期的痘痘冒了出来，你对着镜子照了很久。', '你第一次被请了家长，回家路上心里七上八下。', '你写满了整整一本练习册，手指磨出了茧。', '初中的课程多了起来，你开始熬夜写作业。', '你和最好的朋友闹了别扭，后来又和好了。'];
      return { text: pickText(life, p3), tone: 'neutral' };
    }
    if (life.flags.inSchool && age <= 17) {
      var p4 = ['高中的课表排得满满当当，你习惯了早出晚归。', '你在堆成山的试卷里抬起头，窗外天已经黑了。', '晚自习后和同学去校门口吃一碗面，是一天里最放松的时候。', '你把理想大学的照片贴在课桌角上。', '成绩起起落落，你学会了给自己打气。', '体育课被数学老师占了，全班哀嚎一片。'];
      return { text: pickText(life, p4), tone: 'neutral' };
    }
    if (age >= 18 && age <= 24 && life.flags.inSchool) {
      if (life.flags.masters) {
        var pm = ['你跟着导师做项目、读文献，实验室的灯亮到很晚。', '同门一起撸串吐槽，说着毕业后的打算。', '你第一次投出论文（参加组会汇报），紧张得手心出汗。'];
        return { text: pickText(life, pm), tone: 'neutral' };
      }
      if (life.flags.college3yr) {
        var pc3 = ['三年的课程一边上一边实习，你开始明白课本和工作的距离。', '你考了几个资格证，又打印了一摞简历。', '宿舍里聊得最多的是：专升本、找工作还是回老家。'];
        return { text: pickText(life, pc3), tone: 'neutral' };
      }
      var p5 = ['大学的生活散漫又自由：上课、社团、宿舍夜聊、通宵赶作业。', '你参加了社团（学生会），认识了一群天南地北的朋友。', '你第一次一个人去图书馆泡到闭馆。', '期末周的走廊里全是背书的人，你也加入了。', '你盘算着这个月的生活费，还是忍不住点了顿外卖。', '校园里的四季很好看，你拍了好多照片。'];
      return { text: pickText(life, p5) + regionCue, tone: 'neutral' };
    }
    if (life.world === 'china' && age >= 18 && age < 60 && !life.flags.inSchool) {
      if (life.flags.jobless > 0) { life.flags.jobless = 0; return { text: pickText(life, ['找工作的这段日子，你跑了很多地方，投了很多份简历，回复寥寥。', '你把招聘软件翻了一遍又一遍，面试表上写着“等通知”。', '你在人才市场（招聘会）转了一上午，手里的简历发完了。']), tone: 'neutral' }; }
      var cnSlices = ['这一年你照常通勤上班，早晚高峰挤地铁（公交），日子在打卡声中过去。', '工作不算轻松，但每月工资按时到账，扣完五险一金和房租还能攒一点。', '这一年公司业务起起落落，你开不完的会、改不完的方案。', '你刷着同学群里的消息，有人升职、有人晒娃、有人回了老家。', '忙了一整年，你抢到票回家过了个年，七天假期一眨眼就没了。', '周末你把屋子彻底打扫了一遍，洗了床单，点了杯奶茶犒劳自己。', '你给自己定了个存钱计划，每月发工资先转一笔定期。', '下班路上你戴着耳机听歌，城市的霓虹从身边滑过去。'];
      var tagS = life.job ? life.job.tag : '';
      var tagSlices = {
        gov: ['你在单位里写材料、报表格、接电话，一天下来茶杯还没顾上喝。', '年底考核又拿了个“称职”。领导拍拍你肩膀说：“年轻人好好干。”', '你把一份文件改了六遍，终于通过了。窗外的天已经黑了。', '单位组织学习（团建），你在台下认真记了满满两页笔记。'],
        edu: ['你改完最后一本作业，嗓子有点哑。走廊里还有学生探头问问题。', '教师节那天，讲台上多了几支花和一张歪歪扭扭的贺卡。', '你已经讲了几百遍同一个知识点，可看着学生恍然大悟的样子，还是会笑。', '家长会上你讲得口干舌燥，散会时被几位家长围住问问题。'],
        health: ['连轴转了一天的门诊（病房），你靠在椅背上闭了会儿眼。', '病人出院时握着你的手说谢谢，你觉得再累也值了。', '值了一个夜班，交完班你回家倒头就睡。', '你参加义诊，给排队的老人量血压、讲注意事项。'],
        tech: ['需求又改了。你盯着屏幕改到后半夜，终于把最后一版发了出去。', '线上出了个小故障，你远程处理完，长舒一口气。', '你写了一天代码（方案），抬头时窗外已经是晚霞。', '团队复盘会上，你提的建议被采纳了。'],
        rider: ['今天跑了几十单，超时了一单。你在路边扒了两口盒饭，又接了下一单。', '雨天路滑，你骑得很慢，手机导航一直在催。', '你记住了这座城市大部分小区的近路和电梯位置。', '深夜收工，你数了数今天的收入，给家里发了个红包。'],
        factory: ['机器轰鸣了一整天，你戴着耳塞站在流水线前，手上动作练成了本能。', '班组赶工期，你连着上了几个夜班，倒头就睡。', '你带了个新来的徒弟，把看家本事一样样教给他。', '厂里检修设备，你们班提前完成了任务，班长请客吃了大排档。'],
        farm: ['今年的收成要看天。你蹲在地头，捻着一穗麦子看长势。', '天不亮就下地（出海）了，回来时裤脚全是泥。', '你去镇上赶集卖菜，讨价还价的声音此起彼伏。', '村里推广新品种，你抱着试试看的心态报了名。'],
        shop: ['店里守了一天，客人零零散散。你数了数今天的营业额，叹了口气又笑了。', '晚上盘点进货，算盘（计算器）按得飞快。', '老顾客又来了，还带了朋友来捧场。', '你把店面重新收拾了一遍，门口挂上了红招牌。'],
        sales: ['陪客户跑了一天，吃饭时喝了几杯。单子还没定，饭桌先热络了。', '月底冲业绩，你把电话清单又翻了一遍。', '你被客户拒绝了七八次，第九次终于听到了“可以”。', '你在朋友圈发了产品广告，被几个老同学默默点了赞。'],
        service: ['站了一整天，腿有点酸。打烊时你把桌椅擦得干干净净。', '今天遇到个难缠的客人，你陪着笑，转身深吸了一口气。', '你学会了双手端盘、报菜名，也学会了察言观色。', '同事们下班约了宵夜，你们在路边摊聊到很晚。'],
        creative: ['你改稿改到第八版，甲方（客户）终于说“就这样吧”。', '数据比昨天好了一点，你截图保存，心里偷偷高兴。', '你熬到凌晨剪完片子（写完稿子），发布后不停地刷新后台。', '有人私信夸你的作品，你把那条消息看了三遍。'],
        care: ['你照顾的老人（孩子）今天笑了，还叫了你的名字。', '夜里起了几次床，帮人翻身、喂水，天就亮了。', '雇主（家属）说“辛苦你了”，还多给了你两百块钱。', '你细心记下每天的用药（饮食）时间，从没出过差错。']
      };
      if (tagSlices[tagS]) cnSlices = tagSlices[tagS].concat(cnSlices.slice(0, 3));
      var cnT = pickText(life, cnSlices);
      if (life.income > 0 && rng.chance(0.22)) cnT += (life.focus === 'money' ? ' 这一年你拼命攒钱，年底算下来存下了 ' : ' 年底算账，你攒下了 ') + fmtMoney(Math.max(0, life.income * (life.focus === 'money' ? 0.3 : 0.22)), life.cur) + '。';
      return { text: cnT + (rng.chance(0.3) ? regionCue : ''), tone: 'neutral' };
    }
    if (age >= 18 && age < 60 && !life.flags.inSchool) {
      if (life.flags.jobless > 0) { life.flags.jobless = 0; return { text: pickText(life, ['找工作的这段日子，你跑了很多地方，递了很多份简历。', '你在职业介绍所（招聘会）排了半天的队。']), tone: 'neutral' }; }
      var jobs = ['这一年你照常上班，日子在打卡声中过去。', '工作不算轻松，但每月工资按时到账。', '你在车间（办公室）里度过了平淡的一年，攒下了一点钱。', '你跟着老板（师傅）学了点新本事。', '繁忙的一年后，你请了几天假，睡了几个懒觉。', '你和同事们一起完成了项目，老板请大家吃了顿饭。'];
      var t = pickText(life, jobs);
      if (life.income > 0 && rng.chance(0.22)) t += ' 年底算账，你攒下了' + fmtMoney(Math.max(0, life.income * 0.25), life.cur) + '。';
      return { text: t, tone: 'neutral' };
    }
    if (life.retired || age >= 60) {
      if (age >= 75) {
        var pOld = life.world === 'china'
          ? ['你的动作慢了下来，每天按时吃药、晒太阳，看看窗外。', '你坐在楼下和老邻居聊天，说着说着就聊起了从前。', '你把老相册翻出来，指给小辈认照片里的人。', '午后你躺在藤椅上打了个盹，醒来听见蝉鸣。']
          : ['你走得慢了些，喜欢坐在窗边晒太阳。', '你翻着旧相册，想起那些已经远去的人。', '你每天在院子里走两圈，和路过的邻居点头问好。'];
        return { text: pickText(life, pOld), tone: 'neutral' };
      }
      var arr4 = life.world === 'china'
        ? ['退休的日子波澜不惊，你早上买菜、下午接孙子（晒太阳）。', '公园里下棋、遛弯、跳广场舞，你慢慢有了自己的圈子。', '手机里全是养生文章和老同学群的消息，你偶尔也会出门走走。', '老同事渐渐少了，你开始习惯一个人待着。', '你报了个老年大学（兴趣班），学书法、唱歌，认认真真当起了学生。', '你学会了用手机买菜、挂号，逢人就夸现在真方便。', '周末孩子（孙辈）回来了，你忙前忙后张罗了一桌子菜。', '你起了个大早去赶早市，拎回一把带着露水的青菜。']
        : ['退休的日子波澜不惊，你学会了慢下来。', '早上买菜、下午晒太阳，一天就这么过去了。', '老朋友渐渐少了，你开始习惯一个人待着。', '你在电视（手机）上看外面的世界，偶尔也会出门走走。', '你在院子里种了些花，开得正好。'];
      return { text: pickText(life, arr4) + (rng.chance(0.25) ? regionCue : ''), tone: 'neutral' };
    }
    return { text: pickText(life, ['又一年过去了。', '日子照常向前走。', '这一年没什么大事，平平安安。']), tone: 'neutral' };
  }

  /* ---------- 同龄人推进 ---------- */
  function stepPeer(peer) {
    if (!peer.alive) return;
    var c = peer.country;
    if (!peer._rng) peer._rng = new RNG(peer._rngSeed);
    peer.simAge++;
    var age = peer.simAge;
    var q;
    if (age < 1) q = (c.infant / 1000);
    else if (age < 5) q = (c.infant / 1000) * 0.16;
    else if (age < 15) q = 0.0006 * (1 + (78 - c.life) / 70);
    else { var b = 0.09; var a = 0.7 * b / (Math.exp(b * c.life) - 1); q = a * Math.exp(b * age); }
    if (peer._rng.chance(clamp(q, 0, 0.8))) {
      peer.alive = false; peer.deathAge = age;
      peer.cause = pickPeerCause(peer, age);
      peer.status = '已离世（' + peer.cause + '）';
      return;
    }
    peer.income = peerIncome(peer, age);
    peer.status = peer.cn ? peerStatusCn(peer, age) : peerStatus(peer, age);
    if (peer._rng.chance(0.02)) peer.happy = clamp(peer.happy + peer._rng.range(2, 6), 10, 95);
  }
  function pickPeerCause(peer, age) {
    if (age < 1) return '新生儿疾病';
    if (age < 5) return peer.country.infant > 30 ? '疟疾或肺炎' : '意外';
    if (age < 45) return '交通事故或意外';
    if (age < 70) return '心脏病';
    return '衰老';
  }
  function peerIncome(peer, age) {
    var c = peer.country;
    if (age < 18 || age > 66) return 0;
    return Math.round(c.gdp * (0.6 + (peer.happy / 100) * 0.5) * (age < 25 ? 0.7 : 1));
  }
  function peerStatusCn(peer, age) {
    var c = peer.country;
    if (age < 6) return '在家由老人或父母带着';
    if (age < 12) return c.urban > 60 ? '上小学，周末上兴趣班' : '在镇上的小学读书';
    if (age < 15) return '读初中，开始有升学压力';
    if (age < 18) return '在题海里备战中考/高考';
    if (age < 22) return '读大学或已经出来打工';
    if (age < 30) return peer.income > c.gdp ? '在城里上班，偶尔加班' : '在城里打工攒钱';
    if (age < 45) return peer.happy > 60 ? '成了家，日子有奔头' : '为房贷和生活奔波';
    if (age < 60) return '上有老下有小，撑着这个家';
    return '退休了，带孙辈或跳广场舞';
  }
  function peerStatus(peer, age) {
    var c = peer.country; var s = '';
    if (age < 6) s = '在家人的照料下长大';
    else if (age < 12) s = c.edu > 8 ? '上小学' : (c.edu < 5 ? '偶尔上学，帮家里干活' : '上小学');
    else if (age < 18) s = c.edu > 9 ? '读中学' : (c.edu < 5 ? '已经辍学干活' : '一边上学一边帮工');
    else if (age < 25) s = c.gdp > 15000 ? '读书或刚工作' : '在城里打工';
    else if (age < 45) s = peer.happy > 60 ? '成了家，日子有奔头' : (peer.income > c.gdp * 1.2 ? '工作忙碌，收入尚可' : '为生计奔波');
    else if (age < 62) s = '上有老下有小，撑着家';
    else s = '退休在家，含饴弄孙';
    return s;
  }

  /* ---------- 核心：推进一步 ---------- */
  function stepYear(life) {
    if (life.deceased) return null;
    life.age++;
    var rng = life.rng, age = life.age, c = life.country;

    // 同龄人推进
    for (var p = 0; p < life.peers.length; p++) stepPeer(life.peers[p]);

    // 学龄推进
    if (age === 6 && !life.flags.droppedOut) {
      var enrollProb = clamp(0.35 + c.edu / 15 + (life.family.tier === '贫困' ? 0.12 : 0.28) + (life.family.urban ? 0.1 : -0.05), 0.25, 0.98);
      if (rng.chance(enrollProb)) { life.flags.inSchool = true; life.eduLevel = '小学'; }
      else { life.flags.inSchool = false; life.eduLevel = '未上学'; life.flags.droppedOut = true; }
    }
    if (life.flags.inSchool && age === 12 && life.eduLevel === '小学') life.eduLevel = '初中';
    if (life.flags.inSchool && age === 15 && (life.eduLevel === '初中' || life.eduLevel === '小学')) life.eduLevel = '高中';
    if (life.flags.inSchool && age === 18 && (life.eduLevel === '高中' || life.eduLevel === '初中' || life.eduLevel === '职校')) { life.flags.inSchool = false; }
    if (life.flags.inSchool && life.flags.uni && life.flags.college3yr && age === 21) { life.eduLevel = '大专'; life.flags.uni = false; life.flags.college3yr = false; life.flags.inSchool = false; }
    if (life.flags.inSchool && life.flags.uni && !life.flags.college3yr && age === 22) { life.eduLevel = '大学'; life.flags.uni = false; life.flags.inSchool = false; }
    if (life.flags.inSchool && life.flags.masters && age === 24) { life.eduLevel = '硕士'; life.flags.masters = false; life.flags.inSchool = false; }

    var beats = [];
    var deathQ = deathProbability(life);
    if (rng.chance(deathQ)) {
      life.deceased = true;
      life.deathAge = age;
      life.causedBy = pickCause(life);
      life.age = age;
      beats.push({ type: 'death', age: age, text: deathText(life), cause: life.causedBy });
      life.history.push({ age: age, happy: r1(life.stats.happy), tone: 'bad', summary: '离世' });
      // 最后一次推进同龄人
      return { age: age, beats: beats, dead: true };
    }

    yearDrift(life);
    updateEconomy(life);

    var pendingChoice = null;
    var dec = eligibleDecision(life);
    if (dec) {
      pendingChoice = dec;
      life._pending = dec;
    }

    // 中国时代事件
    if (life.world === 'china') {
      var eraBeat = chinaEraBeat(life);
      if (eraBeat) beats.push(eraBeat);
    }

    // 年度自动文本
    var slice = lifeSlice(life);
    if (slice) beats.push({ type: 'text', age: age, text: slice.text, tone: slice.tone });

    // 随机事件（决策年只 45% 概率，避免挤在一起）
    if (!dec || rng.chance(0.35)) {
      if (rng.chance(dec ? 0.5 : 0.36)) {
        var e = rollEvent(life);
        if (e) beats.push({ type: 'text', age: age, text: e.text, tone: e.tone || 'neutral', ref: e.ref });
      }
    }

    if (pendingChoice) {
      beats.push({
        type: 'choice', age: age, id: pendingChoice.def.id,
        text: pendingChoice.def.text(life),
        options: pendingChoice.options.map(function (o) { return { label: typeof o.label === 'function' ? o.label(life) : o.label }; })
      });
    }

    // 检查点
    if (age === 5 || age === 15 || age === 30 || age === 50 || age === 70) {
      beats.push({ type: 'checkpoint', age: age, data: checkpointData(life) });
    }

    life.history.push({
      age: age,
      happy: r1(life.stats.happy),
      tone: beats.length && beats[0].tone === 'bad' ? 'bad' : 'neutral',
      summary: slice ? slice.text.slice(0, 18) : ''
    });

    return { age: age, beats: beats, dead: false };
  }

  function deathText(life) {
    var age = life.age, c = life.country;
    if (age < 1) return '你还不到一岁。一场' + life.causedBy + '带走了你，你甚至还没来得及记住这个世界的样子。';
    if (age < 5) return '疾病来得太快，家里抱着你跑了几里路也没能赶得上。你在' + age + '岁这一年离开了。';
    if (age < 18) return '一次意外（疾病）夺走了你的生命。你的人生停在了' + age + '岁。';
    if (age < 45) return '你不曾想过会这么快。' + life.causedBy + '让你的人生停在了' + age + '岁。';
    if (age < 70) return '这一年的' + life.causedBy + '，让你匆匆告别了这个世界。';
    return '在' + age + '岁这年，你安静地走了。医生说，是' + life.causedBy + '。';
  }

  function chooseOption(life, choiceId, optionIndex) {
    var dec = life._pending;
    if (!dec || dec.def.id !== choiceId) {
      // 尝试从队列中查找
      var dd = findDecision(choiceId);
      if (!dd) return null;
      var opts = availableOptions(life, dd);
      var res = opts[optionIndex].run(life, life.rng);
      life._doneChoices[choiceId] = life.age || 1;
      return res;
    }
    if (optionIndex < 0 || optionIndex >= dec.options.length) return null;
    var out = dec.options[optionIndex].run(life, life.rng);
    life._doneChoices[choiceId] = life.age;
    life._pending = null;
    if (out.tone === undefined) out.tone = 'neutral';
    return out;
  }

  function checkpointData(life) {
    var rankList = [];
    for (var i = 0; i < life.peers.length; i++) rankList.push({ name: life.peers[i].name, country: life.peers[i].country.name, alive: life.peers[i].alive, age: life.peers[i].simAge, status: life.peers[i].status, income: life.peers[i].income, flag: life.peers[i].country.flag });
    // 收入排位：与同龄人比较（含国家平均）
    var myScore = life.income * (life.income > 0 ? 1 : 0) + life.wealth * 0.02;
    var higher = 0, total = 1, incomes = [myScore];
    for (var j = 0; j < life.peers.length; j++) if (life.peers[j].alive) incomes.push(life.peers[j].income + 1);
    for (var k = 0; k < incomes.length; k++) if (incomes[k] > myScore) higher++;
    var rankPct = Math.round(100 * (1 - higher / incomes.length));
    return { age: life.age, peers: rankList, rankPct: rankPct, income: life.income, wealth: life.wealth };
  }

  /* ---------- 终局总结 ---------- */
  function wealthPercentile(life) {
    var c = life.country;
    var ratio = Math.max(0, life.wealth) / Math.max(300, c.gdp * 0.8);
    // 对数正态近似：多数人集中在低财富区间
    var rr = Math.pow(ratio, 0.8);
    var p = 100 * rr / (rr + 3.2);
    return clamp(Math.round(p), 1, 99);
  }

  function summarize(life) {
    var c = life.country;
    var age = life.deathAge;
    var diff = r1(age - c.life);
    var wp = wealthPercentile(life);
    var bestYears = [];
    var sorted = life.history.slice().sort(function (a, b) { return b.happy - a.happy; });
    for (var i = 0; i < Math.min(4, sorted.length); i++) bestYears.push(sorted[i].age);
    var thoughts = [];
    thoughts.push('这一生里，你最幸福的时刻集中在' + bestYears.map(function (a) { return a + ' 岁'; }).join('、') + '左右。');
    if (life.world === 'china') {
      thoughts.push('你出生在' + (life.province.name) + (life.city && life.city !== life.province.name ? '·' + life.city : '') + '（' + (life.placeType || (life.family.urban ? '城市' : '农村')) + '），' +
        (life.family.onlyChild ? '是家里的独生子女' : '有 ' + life.family.siblings + ' 个兄弟姐妹') + '。');
      if (life.flags.leftBehind) thoughts.push('小时候你曾是留守儿童，跟着爷爷奶奶长大。');
      if (life.flags.eduTier) thoughts.push('高考那年，你的结果是：' + life.flags.eduTier + '。');
      else if (life.eduLevel === '职校') thoughts.push('你没有走高考那条路，而是进了职高学技术。');
      if (life.flags.publicJob) thoughts.push('后来你端上了“铁饭碗”，成了亲戚眼里有出息的人。');
      if (life.flags.bigTech) thoughts.push('你在大厂写代码、做项目，拿过让人羡慕的薪水，也熬过很多夜。');
      if (life.flags.debt > 0) thoughts.push('直到最后，你名下还有没还完的债（多半是房贷）。');
      if (life.flags.kids > 0 && life.flags.jiwa) thoughts.push('你为孩子操碎了心，也像你的父母当年一样。');
      if (life.jobHistory && life.jobHistory.length >= 2) {
        var uj = [], seenU = {};
        for (var u = 0; u < life.jobHistory.length; u++) { var un = life.jobHistory[u].name.replace('（带团队）', ''); if (!seenU[un]) { seenU[un] = 1; uj.push(un); } }
        thoughts.push('这一生你做过 ' + uj.length + ' 份工作：' + uj.slice(0, 5).join('、') + (uj.length > 5 ? '…' : '') + '。');
      }
      else if (life.jobHistory && life.jobHistory.length === 1) thoughts.push('你干了大半辈子的工作，是' + life.jobHistory[0].name + '。');
      if (life.flags.served) thoughts.push('年轻时你当过兵，那段日子成了你一辈子的底气。');
      if (life.flags.divorced) thoughts.push('你经历过一段婚姻，最后选择了好聚好散。');
      if (life.flags.chronic) thoughts.push('中年以后，慢性病成了你每天都要打交道的“老伙计”。');
      if (life.flags.region2) thoughts.push('你一辈子生活在' + life.region2 + '，' + (life.region2 === '东北部' ? '见过老工业基地的热闹，也见过年轻人外出闯荡。' : life.region2 === '南部' ? '习惯了潮湿的夏天和凉茶。' : life.region2 === '西部' ? '山多、雨多、火锅香。' : life.region2 === '北部' ? '风大、面香、天很蓝。' : '四季分明，日子按节气过。'));
    } else if (life.flags.interest) {
      thoughts.push('六岁那年你迷上了' + life.flags.interest + '，它陪你走过了很长很长的路。');
    }
    if (life.flags.married) thoughts.push('你和' + life.spouse + '在' + life.marriedAge + '岁成了家。');
    else thoughts.push('你这一生没有结婚，一个人也走完了全程。');
    if (life.flags.kids > 0) thoughts.push('你养育了' + life.flags.kids + '个孩子。');
    if (life.world === 'china') {
      if (life.flags.migrated === 1) thoughts.push('你曾离开家乡，去更大的城市打拼。');
    } else if (life.flags.migrated === 2) thoughts.push('你曾离开故土，去很远的国家讨生活。');
    else if (life.flags.migrated === 1) thoughts.push('你曾离开家乡，去更大的城市寻找机会。');
    if (life.flags.aiSkill) thoughts.push('人到中年，你硬着头皮学会了和 AI 一起工作。');
    if (life.flags.debt > 0 && life.world !== 'china') thoughts.push('直到最后，你名下还有没还完的债。');
    else if (life.flags.ownedHouse) thoughts.push('你留下了一套属于自己的房子。');
    thoughts.push('有人问你这一生过得怎么样，你说：' + epilogueLine(life));
    for (var n = 0; n < life.notes.length; n++) thoughts.push('你曾在' + life.notes[n].age + '岁写下：“' + life.notes[n].text + '”');

    var jobName = life.job ? life.job.name : (life.flags.inSchool ? '学生' : '没有固定职业');
    if (life.retired) jobName = '已退休（前职：' + jobName + '）';

    return {
      name: life.name,
      gender: life.gender === 'm' ? '男' : '女',
      country: c.name, flag: c.flag,
      birthYear: life.birthYear,
      deathYear: life.birthYear + age,
      age: age,
      cause: life.causedBy,
      comparedToAvg: diff,
      countryLife: c.life,
      eduLevel: life.eduLevel,
      job: jobName,
      married: life.flags.married,
      spouse: life.spouse,
      kids: life.flags.kids,
      wealth: Math.round(life.wealth),
      wealthText: fmtMoney(life.wealth, life.cur),
      cur: life.cur || '$',
      world: life.world || 'world',
      place: life.world === 'china' ? ((life.province ? life.province.name : '中国') + (life.city && life.city !== life.province.name ? life.city : '') + ' · ' + (life.placeType || (life.family.urban ? '城市' : '农村'))) : c.name,
      city: life.city || '',
      placeType: life.placeType || '',
      region2: life.region2 || '',
      jobHistory: (function(){ trackJob(life); return (life.jobHistory || []).map(function (j) { return j.name; }); })(),
      hukou: life.flags.hukou || '',
      onlyChild: !!life.family.onlyChild,
      eduTier: life.flags.eduTier || '',
      wealthPct: wp,
      stats: { health: Math.round(life.stats.health), happy: Math.round(life.stats.happy), know: Math.round(life.stats.know), social: Math.round(life.stats.social) },
      history: life.history,
      thoughts: thoughts,
      peers: life.peers.map(function (p) { return { name: p.name, country: p.country.name, flag: p.country.flag, alive: p.alive, age: p.alive ? p.simAge : p.deathAge, cause: p.cause }; }),
      milestones: life.milestones,
      bio: buildBio(life, {
        place: life.world === 'china' ? ((life.province ? life.province.name : '中国') + (life.city && life.city !== life.province.name ? life.city : '') + ' · ' + (life.placeType || (life.family.urban ? '城市' : '农村'))) : c.name,
        summaryLine: buildSummaryLine(life, diff, wp),
        history: life.history, diff: diff, wp: wp
      }),
      summaryLine: buildSummaryLine(life, diff, wp)
    };
  }

  function buildBio(life, sm) {
    var c = life.country;
    var paras = [];
    var place = sm.place;
    var fam = life.family;
    var p1 = '';
    if (life.world === 'china') {
      p1 = life.birthYear + '年，' + life.name + '出生在' + place + '的一个' + fam.tier + '家庭。' +
        (fam.onlyChild ? '作为独生子女，' : (function () {
          if (fam.sibList && fam.sibList.length) {
            var cm = {}, label = [];
            for (var q = 0; q < fam.sibList.length; q++) cm[fam.sibList[q]] = (cm[fam.sibList[q]] || 0) + 1;
            for (var kk in cm) if (Object.prototype.hasOwnProperty.call(cm, kk)) label.push((cm[kk] > 1 ? cm[kk] + '个' : '一个') + kk);
            return '家里还有' + label.join('、') + '，';
          }
          return '家里有 ' + fam.siblings + ' 个兄弟姐妹，';
        })()) +
        '父亲' + (fam.fatherJob ? '是' + fam.fatherJob : '在外劳作') + '，母亲' + (fam.motherJob ? '是' + fam.motherJob : '操持家务') + '。' +
        (life.flags.leftBehind ? '小时候父母外出打工，他（她）跟着老人长大。' : '童年在' + (fam.urban ? '城市' : '乡下') + '度过。');
    } else {
      p1 = '在' + c.name + '，' + life.name + '出生在一个' + fam.tier + '家庭，父母辛勤工作，把日子一点点撑起来。';
    }
    paras.push(p1);
    var p2;
    if (life.flags.droppedOut) p2 = '没读完书，' + (life.age >= 12 ? '十几岁就离开学校，' : '早早') + '跟着大人打工，很早就尝到了生活的重量。';
    else if (life.flags.eduTier) p2 = '读书这条路走得并不轻松，高考那年，结果是“' + life.flags.eduTier + '”。' + (life.flags.eduTier === '落榜' ? '那个夏天很长，后来还是站了起来。' : '此后带着行李去了新的城市，开始独立生活。');
    else if (life.eduLevel === '职校') p2 = '没有挤高考的独木桥，进了职高学一门手艺，靠双手吃饭。';
    else if (life.eduLevel === '大学' || life.eduLevel === '硕士' || life.eduLevel === '博士') p2 = '一路读到了' + life.eduLevel + '，书本给了更宽的视野，也带来了更多的选择与焦虑。';
    else if (life.eduLevel === '高中') p2 = '读完了高中，后来在社会的课堂里继续学习。';
    else p2 = '书读得不多，但在生活里学会了很多本事。';
    paras.push(p2);
    var jhRaw = life.jobHistory || [];
    var jh = [], seenJ = {};
    for (var ji = 0; ji < jhRaw.length; ji++) {
      var jn = jhRaw[ji].name.replace('（带团队）', '');
      if (!seenJ[jn]) { seenJ[jn] = 1; jh.push(jhRaw[ji]); }
    }
    var p3;
    if (jh.length === 0) p3 = '大半生都在为生计与家庭奔波。';
    else if (jh.length === 1) p3 = '第一份工作成了干得最久的工作——“' + jh[0].name.replace('（带团队）', '') + '”。';
    else p3 = '第一份工作是“' + jh[0].name.replace('（带团队）', '') + '”，后来陆续做过' + jh.slice(1, 5).map(function (j) { return '“' + j.name.replace('（带团队）', '') + '”'; }).join('、') + (jh.length > 5 ? '……' : '') + '，每一份工作都留下一点痕迹。';
    if (life.flags.served) p3 += '年轻时还当过兵。';
    if (life.flags.bigTech) p3 += '在大厂拿过让人羡慕的薪水，也熬过很多夜。';
    if (life.flags.publicJob) p3 += '后来端上了“铁饭碗”，成了亲戚眼里有出息的人。';
    if (life.flags.business) p3 += '也曾自己扛起一门小生意。';
    paras.push(p3);
    var p4 = '';
    if (life.flags.married) p4 += life.marriedAge + '岁那年，与' + life.spouse + '成了家。';
    else if (life.flags.divorced) p4 += '经历过一段婚姻，最后选择了和平分开。';
    else p4 += '这一生没有结婚，一个人也走到了最后。';
    if (life.flags.kids > 0) p4 += '养大了' + life.flags.kids + '个孩子，为他们的学费、工作和婚事操碎了心。';
    else if (life.flags.dink) p4 += '和伴侣商量后决定不要孩子，把日子过成两个人想要的样子。';
    if (life.flags.ownedHouse) p4 += '后来有了自己的房子，哪怕背着房贷，也算有了根。';
    else if (life.flags.debt > 0) p4 += '房贷（债务）像根绳子，勒了大半辈子。';
    paras.push(p4);
    var p5 = '人到中年，' + (life.focus === 'health' ? '开始认真锻炼、按时体检。' : (life.flags.bigTech ? '经历了行业的起落与“35岁危机”。' : (life.flags.chronic ? '身体开始亮起红灯，慢病成了老伙计。' : (life.flags.layoffYear != null ? '经历过裁员与重新找工作。' : '日子在柴米油盐中慢慢过。'))));
    if (life.flags.aiSkill) p5 += '还硬着头皮学会了和 AI 一起工作。';
    if (life.flags.chronic) p5 += '中年以后，慢性病成了每天都要打交道的伙伴。';
    if (life.flags.divorced) p5 += '婚姻的变故让他（她）学会了一个人面对很多事。';
    paras.push(p5);
    var last = '晚年，' + (life.flags.kids > 0 ? '儿孙绕膝或各奔东西，偶尔热闹，更多是清静。' : '与老伴（老友）相依，或独自安静地生活。') +
      '在' + life.deathAge + '岁那年，因' + life.causedBy + '离开了这个世界。' +
      '这一生' + (sm.diff >= 0 ? '比当地平均寿命多活了' + sm.diff + '年' : '比当地平均寿命少活了' + Math.abs(sm.diff) + '年') +
      (sm.wealth < 0 ? '，最后还背着' + fmtMoney(-life.wealth, life.cur) + '的债。' : '，财富排在当地' + (sm.wp >= 50 ? '前' + (100 - sm.wp) + '%' : '后' + sm.wp + '%。')) +
      '最幸福的日子，留在了' + (sm.history.length ? bestAgeList(sm) : '很小的时候') + '。';
    paras.push(last);
    return paras;
  }
  function bestAgeList(sm) {
    var arr = sm.history.slice().sort(function (a, b) { return b.happy - a.happy; });
    var ages = [];
    for (var i = 0; i < Math.min(3, arr.length); i++) ages.push(arr[i].age + '岁');
    return ages.join('、') + '左右';
  }

  function survivalCurve(life) {
    var L = (life.world === 'china' && life.province) ? life.province.life : life.country.life;
    var im = life.country.infant || 5;
    var b = 0.09, a = 0.32 * b / (Math.exp(b * L) - 1);
    var surv = 1, pts = [];
    for (var age = 0; age <= 100; age++) {
      var q;
      if (age === 0) q = im / 1000 * 0.7;
      else if (age < 5) q = im / 1000 * 0.12;
      else if (age < 15) q = 0.0006 * (1 + (78 - L) / 70);
      else q = a * Math.exp(b * age);
      if (age > 100) q = 0.5;
      surv *= (1 - Math.min(0.9, q));
      pts.push({ age: age, surv: surv });
    }
    return { lifeExp: L, points: pts };
  }

  function epilogueLine(life) {
    if (life.stats.happy >= 68) return '“挺好的，值了。”';
    if (life.stats.happy >= 50) return '“还行吧，跟大多数人一样。”';
    if (life.flags.asylum) return '“能活下来，就已经很好了。”';
    return '“苦是苦了点，可谁家不是这么过来的。”';
  }

  function buildSummaryLine(life, diff, wp) {
    var c = life.country;
    var parts = [];
    var placeName = life.world === 'china' ? ((life.province ? life.province.name : '中国') + (life.city && life.city !== life.province.name ? life.city : '') + ' · ' + (life.placeType || (life.family.urban ? '城市' : '农村'))) : c.name;
    parts.push(placeName + '，' + life.deathAge + '岁');
    if (diff >= 0) parts.push('比当地平均寿命多活了' + diff + '年');
    else parts.push('比当地平均寿命少活了' + Math.abs(diff) + '年');
    if (life.wealth < 0) parts.push('净资产为负（' + fmtMoney(-life.wealth, life.cur) + '）');
    else if (wp >= 50) parts.push('财富排在当地前' + (100 - wp) + '%');
    else parts.push('财富排在当地后' + wp + '%');
    return parts.join(' · ');
  }

  /* ---------- 导出 ---------- */
  window.LifeEngine = {
    createLife: createLife,
    stepYear: stepYear,
    chooseOption: chooseOption,
    summarize: summarize,
    fmtMoney: fmtMoney,
    checkpointData: checkpointData,
    survivalCurve: survivalCurve,
    availableOptionsFor: function (life, choiceId) {
      var d = findDecision(choiceId);
      if (!d) return [];
      return availableOptions(life, d).map(function (o) { return { label: typeof o.label === 'function' ? o.label(life) : o.label }; });
    },
    DECISIONS: DECISIONS,
    EVENTS: EVENTS
  };
})();
