// 運転用の車両性能と線路の規格(路線の種類ごと)。加速度は m/s^2。
(function (RA) {
  const base = { powerNotches: 5, brakeNotches: 7, tractionRate: 0.7, brakeRate: 0.8, doorTime: 2.5, davis: [0.015, 0.0003, 0.00005] };
  RA.vehicles = {
    tram:  { ...base, carLength: 14, maxKmh: 50,  startAccel: 0.85, baseKmh: 25,  weakFieldKmh: 45,  serviceBrake: 1.1, emergencyBrake: 1.6,  radius: 120,  maxGrade: 50,  curveK: 4.0, block: 500,  signalKmh: [0, 25, 40, Infinity] },
    metro: { ...base, carLength: 20, maxKmh: 80,  startAccel: 0.9,  baseKmh: 38,  weakFieldKmh: 70,  serviceBrake: 1.0, emergencyBrake: 1.3,  radius: 400,  maxGrade: 35,  curveK: 4.2, block: 600,  signalKmh: [0, 45, 65, Infinity] },
    rail:  { ...base, carLength: 20, maxKmh: 110, startAccel: 0.75, baseKmh: 40,  weakFieldKmh: 85,  serviceBrake: 1.0, emergencyBrake: 1.25, radius: 800,  maxGrade: 30,  curveK: 4.2, block: 700,  signalKmh: [0, 45, 65, Infinity] },
    hsr:   { ...base, carLength: 25, maxKmh: 285, startAccel: 0.7,  baseKmh: 100, weakFieldKmh: 230, serviceBrake: 0.9, emergencyBrake: 1.1,  radius: 4000, maxGrade: 20, curveK: 4.6, block: 2500, signalKmh: [0, 110, 170, Infinity], davis: [0.012, 0.0002, 0.000012] },
  };
  // 線路の高さ(レール上面、地面からの差)。山や谷では勾配の上限を守るために変わる
  RA.levelHeight = { ground: 0.9, elevated: 8.5, tunnel: -14 };
  RA.trackSpacing = 3.8;
})(window.RA = window.RA || {});
