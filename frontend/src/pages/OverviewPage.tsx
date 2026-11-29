import { Link } from 'react-router'
import './OverviewPage.css'

const features = [
  {
    number: '01',
    title: 'Повідомляйте про проблеми',
    description:
      'Помітили яму, пошкоджене покриття або несправний світлофор? Створіть заявку та позначте місце проблеми на карті.',
  },
  {
    number: '02',
    title: 'Переглядайте карту доріг',
    description:
      'Дізнавайтеся про дорожні проблеми у Львові, переглядайте їхнє розташування та актуальний стан.',
  },
  {
    number: '03',
    title: 'Відстежуйте свої заявки',
    description:
      'Перевіряйте статус поданих звернень і стежте за тим, як змінюється стан їх розгляду.',
  },
]

export default function OverviewPage() {
  return (
    <main className="rm-dashboard rm-welcome">
      <section className="rm-welcome-hero">
        <div className="rm-welcome-hero-content">
          <span className="rm-welcome-eyebrow">
            ROADMAP · ЛЬВІВ
          </span>

          <h1>Ласкаво просимо до RoadMap!</h1>

          <p>
            RoadMap – це система моніторингу стану доріг Львова.
            Тут ви можете повідомляти про дорожні проблеми,
            переглядати їх на карті та відстежувати стан
            поданих заявок.
          </p>

          <div className="rm-welcome-actions">
            <Link to="/" className="rm-welcome-button-primary">
              Переглянути карту
            </Link>

            <Link
              to="/report/new"
              className="rm-welcome-button-secondary"
            >
              Повідомити про проблему
            </Link>
          </div>
        </div>

        <div className="rm-welcome-illustration" aria-hidden="true">
          <div className="rm-welcome-map-symbol">⌖</div>
          <div className="rm-welcome-illustration-title">
            Дороги Львова
          </div>
          <div className="rm-welcome-illustration-text">
            Помічайте. Повідомляйте. Відстежуйте.
          </div>
        </div>
      </section>

      <section
        className="rm-welcome-features"
        aria-labelledby="rm-welcome-features-title"
      >
        <div className="rm-page-title">
          <h2 id="rm-welcome-features-title">
            Що можна зробити в RoadMap?
          </h2>
          <p>
            Основні можливості системи для мешканців міста
          </p>
        </div>

        <div className="rm-welcome-feature-grid">
          {features.map((feature) => (
            <article
              className="rm-welcome-feature-card"
              key={feature.number}
            >
              <span className="rm-welcome-feature-number">
                {feature.number}
              </span>

              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}
