const STAGES: { title: string; status: string }[] = [
  { title: 'Скелет: Vite + React + Capacitor + CI APK', status: '✅ этап 1' },
  { title: 'Движок: экономика, здания-фигуры, войска', status: '✅ этап 2' },
  { title: 'Карта: Европа / Весь мир, выбор страны на карте', status: '⏳ этап 3' },
  { title: 'Фронт: марши и бои', status: '⏳ этап 4' },
  { title: 'Боты, дипломатия, миссии', status: '⏳ этап 5' },
  { title: 'Онлайн: свой релей-сервер (бесплатный хостинг)', status: '⏳ этап 6' },
  { title: 'UI-полировка и релиз v1.0.0', status: '⏳ этапы 7–8' },
];

export default function App() {
  return (
    <main className="shell">
      <div className="shapes" aria-hidden="true">▭ ◼ ▲ ● ◆ ✦</div>
      <h1>1 VS 1 · СТРАНЫ</h1>
      <p className="sub">Перезапуск с нуля — включён режим планирования разработки.</p>
      <p className="version">v1.0.0 · этапы 1–2 готовы: скелет + движок</p>
      <section className="card">
        <h2>План разработки</h2>
        <ul className="stages">
          {STAGES.map((s) => (
            <li key={s.title}>
              <span>{s.title}</span>
              <b>{s.status}</b>
            </li>
          ))}
        </ul>
        <p className="note">Подробности: docs/planning/ROADMAP.md</p>
      </section>
    </main>
  );
}
