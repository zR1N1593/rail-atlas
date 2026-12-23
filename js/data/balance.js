// ゲームバランスの数値はすべてここ。金額は「億円」、運賃だけ「円」。
(function (RA) {
  RA.modes = {
    tram:  { name: '路面電車', kmh: 22, dwell: 0.4, carCap: 60,  carCost: 0.4, cars: [1, 4],  defaultCars: 2, costFactor: 0.35, upkeepCar: 0.0005, width: 3 },
    metro: { name: '地下鉄',   kmh: 48, dwell: 0.6, carCap: 140, carCost: 1.0, cars: [2, 10], defaultCars: 6, costFactor: 1,    upkeepCar: 0.001, width: 5 },
    rail:  { name: '通勤鉄道', kmh: 70, dwell: 0.8, carCap: 150, carCost: 1.2, cars: [4, 15], defaultCars: 8, costFactor: 1.15, upkeepCar: 0.0012, width: 5 },
    hsr:   { name: '高速鉄道', kmh: 210, dwell: 2,  carCap: 80,  carCost: 3.0, cars: [8, 16], defaultCars: 8, costFactor: 2.2,  upkeepCar: 0.004, width: 6 },
  };
  RA.levels = {
    ground:   { name: '地上(地形に合わせる)', perKm: 12, station: 5 },
    elevated: { name: '高架', perKm: 30, station: 12 },
    tunnel:   { name: '地下', perKm: 60, station: 30 },
  };
  RA.balance = {
    startCash: 1500, loanStep: 500, loanMax: 3000, loanRatePerDay: 0.0008,
    moneyScale: 30,            // 1ゲーム日に約1か月分の収支が動く
    trackUpkeepPerKm: 0.004, stationUpkeep: 0.006, // 億円/日(moneyScale 適用前)
    fare: { base: 180, perKm: 15 },
    headway: { min: 2, max: 90, default: 5 },
    serviceStart: 5, serviceEnd: 24,
    // 時間帯別の移動割合(0時〜23時、合計1に正規化して使う)
    hourly: [0, 0, 0, 0, 0, 1, 4, 11, 12, 6, 4, 4, 4, 4, 4, 5, 7, 11, 10, 6, 4, 3, 2, 1],
    speeds: [0, 1, 10, 60, 240], // 実時間1秒で進むゲーム内の分
  };
  // ダイヤの時間帯(時)。境目の時刻は仮。深夜は日付をまたぐ
  RA.PERIODS = [{ name: '朝', from: 6, to: 10 }, { name: '日中', from: 10, to: 16 }, { name: '夕方', from: 16, to: 20 }, { name: '夜', from: 20, to: 23 }, { name: '深夜', from: 23, to: 30 }];
  RA.behaviour = { // 移動手段の選択
    tripsPerResident: 1.3, decayKm: 8,
    yenPerMin: 40, walkWeight: 1, walkKmh: 4.8, accessKm: 1.5, transferMin: 3,
    carKmh: 18, carFixedMin: 12, carYenPerKm: 30, carParkingYen: 700, detour: 1.3,
    logitYen: 260,
  };
  RA.lineColors = ['#d7263d', '#1b6ec2', '#2a9d4b', '#f08a00', '#7b3fa0', '#00a0a8', '#c2478d', '#8a6d3b', '#4b5bd7', '#6b8e23'];
  RA.goals = [10000, 50000, 200000, 500000, 1000000, 3000000];
  RA.achievements = [
    { id: 'first', name: '開業の日', rule: '最初の路線を開業する', test: (g) => g.lines.some((l) => l.builtStops.length > 1) },
    { id: 'transfer', name: '乗換駅', rule: '3路線が集まる駅をつくる', test: (g) => g.stations.some((s) => g.lines.filter((l) => l.builtStops.includes(s.id)).length >= 3) },
    { id: 'loop', name: '環状線', rule: '6駅以上の環状線を開業する', test: (g) => g.lines.some((l) => RA.isLoop(l.builtStops) && l.builtStops.length >= 7) },
    { id: 'long', name: '長距離ランナー', rule: '30km以上の路線を開業する', test: (g) => g.lines.some((l) => g.lineKm(l, true) >= 30) },
    { id: 'profit', name: '黒字経営', rule: '1日の利益を10億円以上にする', test: (g) => g.result && g.result.profit >= 10 },
    { id: 'stations50', name: '駅ネットワーク', rule: '50駅を開業する', test: (g) => g.stations.filter((s) => s.built).length >= 50 },
  ];
})(window.RA = window.RA || {});
