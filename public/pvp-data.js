"use strict";
/* =====================================================================
 * STADIUM NIGHT CARD BASEBALL — PvP / Ranking data layer (v1.1.0)
 * ---------------------------------------------------------------------
 * mode: "local"  → 32 fictional dummy managers + deterministic lineups built
 *                  from the 144 existing players (offline practice data).
 * mode: "server" → swap point. The three functions marked [SERVER SWAP]
 *                  (opponents / leaderboard / settle) become fetch() calls:
 *                    GET  /api/pvp/opponents?rp=<rp>
 *                    GET  /api/pvp/leaderboard?scope=weekly|all
 *                    POST /api/pvp/result {oppId, result}
 *                  UI only ever talks to window.PVP.* so no view code changes.
 * All dummy entries are fictional handles — they never claim to be real people.
 * ===================================================================== */
(function () {
  var MODE = "local"; // "local" | "server"
  var DAILY_LIMIT = 10;
  var SLOTS = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];

  var TIERS = [
    { id: "bronze",   name: "브론즈",   min: 0,    color: "#D08A52", coins: 1000,  gems: 10  },
    { id: "silver",   name: "실버",     min: 1100, color: "#CBD5E1", coins: 2000,  gems: 20  },
    { id: "gold",     name: "골드",     min: 1300, color: "#FFC94A", coins: 3000,  gems: 40  },
    { id: "platinum", name: "플래티넘", min: 1550, color: "#7DF9FF", coins: 5000,  gems: 60  },
    { id: "diamond",  name: "다이아",   min: 1850, color: "#8AB4FF", coins: 8000,  gems: 100 },
    { id: "master",   name: "마스터",   min: 2200, color: "#FF7AD9", coins: 12000, gems: 200 }
  ];

  /* 32 fictional manager profiles — no real people, no real club names. */
  var PROFILES = [
    { id: "P01", handle: "타카하시_감독",   teamName: "사쿠라나인",     rp: 2640, w: 286, l: 74,  streak: 7, teamId: "G"  },
    { id: "P02", handle: "하야부사XI",      teamName: "하야부사",       rp: 2510, w: 271, l: 82,  streak: 5, teamId: "T"  },
    { id: "P03", handle: "미도리카와_감독", teamName: "그린소드",       rp: 2385, w: 254, l: 90,  streak: 3, teamId: "S"  },
    { id: "P04", handle: "쿠로가네_감독",   teamName: "흑철 나인",      rp: 2240, w: 240, l: 98,  streak: 2, teamId: "M"  },
    { id: "P05", handle: "아카츠키 마사토", teamName: "새벽의 검",      rp: 2170, w: 231, l: 101, streak: 4, teamId: "E"  },
    { id: "P06", handle: "시라유키 렌",     teamName: "백설 이글스",    rp: 2095, w: 224, l: 104, streak: 1, teamId: "M"  },
    { id: "P07", handle: "오로라 켄지",     teamName: "오로라 스톰",    rp: 2020, w: 218, l: 108, streak: 0, teamId: "F"  },
    { id: "P08", handle: "호타루 쇼",       teamName: "반딧불 파이어",  rp: 1950, w: 210, l: 112, streak: 3, teamId: "L"  },
    { id: "P09", handle: "미나토 하루키",   teamName: "항구의 매",      rp: 1905, w: 204, l: 115, streak: 0, teamId: "B"  },
    { id: "P10", handle: "코토네 유이",     teamName: "고요한 날개",    rp: 1865, w: 199, l: 118, streak: 2, teamId: "F"  },
    { id: "P11", handle: "류진 소타",       teamName: "류진 클럽",      rp: 1825, w: 193, l: 120, streak: 0, teamId: "D"  },
    { id: "P12", handle: "아사히 카나타",   teamName: "아침노을 클럽",  rp: 1790, w: 189, l: 124, streak: 1, teamId: "G"  },
    { id: "P13", handle: "카제하야 료",     teamName: "바람의 칼날",    rp: 1750, w: 184, l: 127, streak: 3, teamId: "H"  },
    { id: "P14", handle: "츠바키 아오이",   teamName: "동백 가디언",    rp: 1710, w: 180, l: 129, streak: 0, teamId: "C"  },
    { id: "P15", handle: "나기사 켄토",     teamName: "파도소리 나인",  rp: 1675, w: 176, l: 132, streak: 2, teamId: "B"  },
    { id: "P16", handle: "스즈카_감독",     teamName: "스즈카 스파크",  rp: 1640, w: 173, l: 135, streak: 0, teamId: "D"  },
    { id: "P17", handle: "히카리 마나부",   teamName: "빛의 방패",      rp: 1600, w: 168, l: 138, streak: 1, teamId: "T"  },
    { id: "P18", handle: "사쿠라이 유우마", teamName: "사쿠라이 나이츠", rp: 1560, w: 164, l: 141, streak: 4, teamId: "L" },
    { id: "P19", handle: "미즈호 타쿠미",   teamName: "미즈호 웨이브",  rp: 1520, w: 160, l: 144, streak: 0, teamId: "F"  },
    { id: "P20", handle: "요루노 케이",     teamName: "야행성 팬텀",    rp: 1475, w: 156, l: 147, streak: 2, teamId: "E"  },
    { id: "P21", handle: "아마기리 슌",     teamName: "소나기 클럽",    rp: 1430, w: 151, l: 150, streak: 0, teamId: "H"  },
    { id: "P22", handle: "하나비시_감독",   teamName: "꽃불 로얄",      rp: 1395, w: 147, l: 153, streak: 1, teamId: "C"  },
    { id: "P23", handle: "츠키노 렌",       teamName: "달빛 루나틱",    rp: 1360, w: 143, l: 156, streak: 3, teamId: "L"  },
    { id: "P24", handle: "타치바나 쇼헤이", teamName: "타치바나 크로스", rp: 1320, w: 139, l: 159, streak: 0, teamId: "G" },
    { id: "P25", handle: "후유키 나오",     teamName: "설원 프리즈",    rp: 1285, w: 135, l: 162, streak: 1, teamId: "M"  },
    { id: "P26", handle: "아키츠키_감독",   teamName: "가을달 블레이드", rp: 1250, w: 131, l: 165, streak: 0, teamId: "E" },
    { id: "P27", handle: "시오카제 히나타", teamName: "소금바람 세일즈", rp: 1215, w: 127, l: 168, streak: 2, teamId: "B" },
    { id: "P28", handle: "야마네 코우",     teamName: "야마네 크래커즈", rp: 1180, w: 123, l: 171, streak: 0, teamId: "D" },
    { id: "P29", handle: "노조미 카이",     teamName: "노조미 레이더스", rp: 1145, w: 119, l: 174, streak: 1, teamId: "S" },
    { id: "P30", handle: "히메카와 켄",     teamName: "히메카와 발키리", rp: 1080, w: 112, l: 179, streak: 0, teamId: "C" },
    { id: "P31", handle: "세이란 아오",     teamName: "세이란 스파이크", rp: 985,  w: 101, l: 187, streak: 2, teamId: "T" },
    { id: "P32", handle: "미하루 토와",     teamName: "봄안개 나인",    rp: 880,  w: 88,  l: 196, streak: 0, teamId: "H"  }
  ];

  function tierOf(rp) {
    var t = TIERS[0];
    for (var i = 0; i < TIERS.length; i++) if (rp >= TIERS[i].min) t = TIERS[i];
    return t;
  }
  function tierById(id) {
    for (var i = 0; i < TIERS.length; i++) if (TIERS[i].id === id) return TIERS[i];
    return TIERS[0];
  }
  function nextTier(rp) {
    for (var i = 0; i < TIERS.length; i++) if (TIERS[i].min > rp) return TIERS[i];
    return null;
  }
  function tierIndex(id) {
    for (var i = 0; i < TIERS.length; i++) if (TIERS[i].id === id) return i;
    return 0;
  }

  function strHash(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Deterministic dummy roster: 10 starters + 3 relief pitchers + 2 bench bats. */
  function buildPool(players) {
    var ids = Object.keys(players);
    var byPos = {};
    SLOTS.forEach(function (s) { byPos[s] = ids.filter(function (id) { return players[id].pos === s; }); });
    return PROFILES.map(function (pr, idx) {
      var r = rng(strHash(pr.handle + "|" + idx));
      var strength = Math.max(0, Math.min(1, (pr.rp - 820) / (2660 - 820)));
      var deck = {}, used = {};
      SLOTS.forEach(function (s) {
        var cand = byPos[s].slice().sort(function (a, b) { return players[b].ovr - players[a].ovr; });
        var maxIdx = Math.max(0, cand.length - 1);
        var topBand = Math.round((1 - strength) * (s === "P" ? 30 : 9));
        var span = s === "P" ? 9 : 2;
        var lo = Math.max(0, Math.min(maxIdx, topBand - span));
        var hi = Math.max(lo, Math.min(maxIdx, topBand));
        var pick = null;
        for (var tries = 0; tries < 12 && !pick; tries++) {
          var c = cand[lo + Math.floor(r() * (hi - lo + 1))];
          if (!used[c]) pick = c;
        }
        if (!pick) pick = cand.filter(function (c) { return !used[c]; })[0] || cand[0];
        deck[s] = pick; used[pick] = true;
      });
      var roster = SLOTS.map(function (s) { return deck[s]; });
      var rpPool = byPos.P.slice().sort(function (a, b) { return players[b].ovr - players[a].ovr; });
      var added = 0;
      for (var i = 0; i < rpPool.length && added < 3; i++) { if (!used[rpPool[i]]) { roster.push(rpPool[i]); used[rpPool[i]] = true; added++; } }
      var hitPool = ids.filter(function (id) { return players[id].pos !== "P"; }).sort(function (a, b) { return players[b].ovr - players[a].ovr; });
      added = 0;
      for (var j = 0; j < hitPool.length && added < 2; j++) { if (!used[hitPool[j]]) { roster.push(hitPool[j]); used[hitPool[j]] = true; added++; } }
      var sum = 0;
      SLOTS.forEach(function (s) { sum += players[deck[s]].ovr; });
      return {
        id: pr.id, handle: pr.handle, teamName: pr.teamName, rp: pr.rp, w: pr.w, l: pr.l, streak: pr.streak,
        teamId: pr.teamId, deck: deck, roster: roster, ovr: Math.round(sum / SLOTS.length), ace: deck.P,
        tier: tierOf(pr.rp).id
      };
    });
  }

  var POOL = null;
  function pool() {
    if (!POOL) POOL = buildPool(PLAYERS);
    return POOL;
  }

  /* weekly standing for dummy managers: deterministic per week so the weekly board
     reshuffles every Monday while staying stable within a week. */
  function weeklyRpOf(o, weekKey) {
    var h = strHash(o.id + ":" + weekKey) % 100;
    return Math.round(o.rp * (0.93 + (h / 100) * 0.13));
  }
  function weeklyRecordOf(o, weekKey) {
    var h = strHash("rec:" + o.id + ":" + weekKey);
    var games = 6 + (h % 18);
    var wr = Math.max(0.22, Math.min(0.84, (o.rp - 700) / 2200));
    var w = Math.round(games * wr);
    return { w: w, l: games - w };
  }
  function teamOvrOf(S) {
    var sum = 0, n = 0;
    SLOTS.forEach(function (s) {
      var id = S.deck && S.deck[s];
      if (id && S.cards && S.cards[id]) { sum += eff(id, S.cards[id].lv).ovr; n++; }
    });
    return n ? Math.round(sum / n) : 0;
  }
  function gainLoss(myRp, oppRp) {
    var gain = Math.max(7, Math.min(42, 14 + Math.round((oppRp - myRp) / 28)));
    var loss = Math.max(5, Math.min(32, 10 + Math.round((myRp - oppRp) / 32)));
    return { gain: gain, loss: loss };
  }

  var PVP = {
    mode: MODE,
    DAILY_LIMIT: DAILY_LIMIT,
    TIERS: TIERS,
    tierOf: tierOf,
    tierById: tierById,
    nextTier: nextTier,
    tierIndex: tierIndex,
    pool: pool,
    getOpp: function (id) {
      var p = pool();
      for (var i = 0; i < p.length; i++) if (p[i].id === id) return p[i];
      return null;
    },
    teamOvr: teamOvrOf,
    gainLoss: gainLoss,

    /* [SERVER SWAP] → GET /api/pvp/opponents?rp=<S.pvp.rp>&exclude=... */
    opponents: function (S, excludeIds) {
      var myRp = S.pvp.rp;
      var ex = {};
      (excludeIds || []).forEach(function (id) { ex[id] = true; });
      var all = pool().slice().map(function (o) {
        return { o: o, d: Math.abs(o.rp - myRp) + (Math.random() - 0.5) * 90 };
      }).sort(function (a, b) { return a.d - b.d; }).slice(0, 11).map(function (x) { return x.o; });
      var cand = all.filter(function (o) { return !ex[o.id]; });
      if (cand.length < 4) cand = all.slice();
      for (var i = cand.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = cand[i]; cand[i] = cand[j]; cand[j] = tmp;
      }
      return cand.slice(0, 4).sort(function (a, b) { return a.rp - b.rp; }).map(function (o) {
        var gl = gainLoss(myRp, o.rp);
        return { opp: o, gain: gl.gain, loss: gl.loss };
      });
    },

    /* [SERVER SWAP] → GET /api/pvp/leaderboard?scope=weekly|all */
    leaderboard: function (scope, S) {
      var wk = S.pvp.weekKey || "";
      var rows = pool().map(function (o) {
        if (scope === "weekly") {
          var rpW = weeklyRpOf(o, wk), rec = weeklyRecordOf(o, wk);
          return { id: o.id, name: o.handle, teamName: o.teamName, teamId: o.teamId, ovr: o.ovr, rp: rpW,
            w: rec.w, l: rec.l, streak: o.streak, tier: tierOf(rpW).id, isMe: false };
        }
        return { id: o.id, name: o.handle, teamName: o.teamName, teamId: o.teamId, ovr: o.ovr, rp: o.rp,
          w: o.w, l: o.l, streak: o.streak, tier: tierOf(o.rp).id, isMe: false };
      });
      var myRp = scope === "weekly" ? S.pvp.weekRp : S.pvp.rp;
      rows.push({
        id: "ME", name: "내 팀", teamName: (typeof userName !== "undefined" && userName) ? userName : "게스트 감독",
        teamId: "ME", ovr: teamOvrOf(S), rp: myRp,
        w: scope === "weekly" ? (S.pvp.weekW || 0) : (S.pvp.w || 0),
        l: scope === "weekly" ? (S.pvp.weekL || 0) : (S.pvp.l || 0),
        streak: S.pvp.streak || 0, tier: tierOf(myRp).id, isMe: true
      });
      rows.sort(function (a, b) {
        return b.rp - a.rp || (b.w - b.l) - (a.w - a.l) || b.w - a.w || a.name.localeCompare(b.name);
      });
      rows.forEach(function (r, i) { r.rank = i + 1; });
      var me = null;
      for (var i = 0; i < rows.length; i++) if (rows[i].isMe) me = rows[i];
      return { rows: rows, me: me };
    },

    /* [SERVER SWAP] → POST /api/pvp/result {oppId, result}; apply returned state/delta.
       Mutates S.pvp and returns a summary for the result screen. */
    settle: function (S, oppId, result) {
      var p = S.pvp, opp = PVP.getOpp(oppId);
      if (!opp) throw new Error("상대를 찾을 수 없어요");
      var beforeRank = PVP.leaderboard("all", S).me.rank;
      var myRp = p.rp;
      var gl = gainLoss(myRp, opp.rp);
      var delta = result === "win" ? gl.gain : result === "lose" ? -gl.loss : 1;
      if (result === "win") { p.streak = (p.streak || 0) + 1; p.bestStreak = Math.max(p.bestStreak || 0, p.streak); p.w = (p.w || 0) + 1; p.weekW = (p.weekW || 0) + 1; }
      else if (result === "lose") { p.streak = 0; p.l = (p.l || 0) + 1; p.weekL = (p.weekL || 0) + 1; }
      else { p.d = (p.d || 0) + 1; }
      var tierBefore = tierOf(p.rp).id;
      p.rp = Math.max(0, p.rp + delta);
      p.weekRp = Math.max(0, (p.weekRp || 0) + delta);
      p.dailyCount = (p.dailyCount || 0) + 1;
      var tierAfter = tierOf(p.rp).id;
      var afterRank = PVP.leaderboard("all", S).me.rank;
      var coins = result === "win" ? 1200 : result === "lose" ? 400 : 600;
      var gems = result === "win" ? 30 : 0;
      var bonusCoins = (result === "win" && p.streak >= 2) ? Math.min(2000, p.streak * 200) : 0;
      var bonusGems = (result === "win" && p.streak > 0 && p.streak % 3 === 0) ? 20 : 0;
      return {
        opp: { id: opp.id, name: opp.handle, teamName: opp.teamName, rp: opp.rp, ovr: opp.ovr, tier: tierOf(opp.rp).id },
        beforeRp: myRp, afterRp: p.rp, delta: delta, baseGain: gl.gain, baseLoss: gl.loss,
        rankBefore: beforeRank, rankAfter: afterRank,
        streak: p.streak, bestStreak: p.bestStreak,
        coins: coins, gems: gems, bonusCoins: bonusCoins, bonusGems: bonusGems,
        tierBefore: tierBefore, tierAfter: tierAfter
      };
    }
  };

  if (typeof window !== "undefined") window.PVP = PVP;
  if (typeof module !== "undefined" && module.exports) module.exports = PVP;
})();
