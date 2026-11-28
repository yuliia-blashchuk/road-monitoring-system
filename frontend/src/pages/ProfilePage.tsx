import { useEffect, useState } from 'react'
import { Link } from 'react-router'

import ApiErrorMessage from '../components/ApiErrorMessage'
import {
  getMyConsents,
  getProfile,
  grantConsent,
  revokeConsent,
  type ConsentStatus,
  type ConsentType,
  type Profile,
} from '../services/roadmapApi'

// Ті самі картки й кнопки, що й у кабінеті служби
import './ServiceDashboardPage.css'

const ROLE_LABELS: Record<string, string> = {
  driver: 'Водій',
  operator: 'Оператор',
  dispatcher: 'Диспетчер',
  police: 'Поліція',
  contractor: 'Підрядник',
  admin: 'Адміністратор',
  data_governance: 'Data Governance',
}

// Назви й пояснення згод - як у табл. 15 звіту
const CONSENT_INFO: Record<ConsentType, { title: string; text: string }> = {
  terms: {
    title: 'Правила користування',
    text: 'Користуватися сервісом RoadMap на умовах правил.',
  },
  personal_data: {
    title: 'Обробка персональних даних',
    text: 'Зберігати акаунт (email, ім’я) і передавати службі заявку з псевдонімом автора.',
  },
  media_sharing: {
    title: 'Передача фото й коментаря',
    text: 'Служба й поліція бачать фото та коментар заявки. Без згоди - лише тип, місце й час.',
  },
  contact: {
    title: 'Контакт для уточнення',
    text: 'Диспетчер може побачити ваш email або телефон, щоб уточнити деталі заявки.',
  },
  email_notifications: {
    title: 'Сповіщення на email',
    text: 'Листи про зміну статусу заявки. Без згоди - сповіщення лише на сайті.',
  },
}

const CONSENT_ORDER: ConsentType[] = [
  'terms',
  'personal_data',
  'media_sharing',
  'contact',
  'email_notifications',
]

function formatDate(value: string | null): string {
  if (!value) return ''
  return new Date(value).toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function consentState(consent: ConsentStatus): { label: string; tone: string } {
  if (consent.active) {
    return { label: `Надано ${formatDate(consent.accepted_at)}`, tone: 'resolved' }
  }
  if (consent.outdated) {
    return { label: 'Оновився текст - потрібна нова згода', tone: 'new' }
  }
  if (consent.revoked_at) {
    return { label: `Відкликано ${formatDate(consent.revoked_at)}`, tone: 'rejected' }
  }
  return { label: 'Не надано', tone: 'rejected' }
}

// Профіль (усі ролі): дані користувача з GET /auth/me.
// Для водія - ще «Мої згоди» (п. 3.5): перегляд, надання й відкликання
// необов'язкових згод (GET /consents/me, PUT і DELETE /consents/me/{тип}).
function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [consents, setConsents] = useState<ConsentStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [savingType, setSavingType] = useState<ConsentType | null>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    getProfile()
      .then(async (user) => {
        // Згоди є лише у водія; інші ролі працюють на підставі договору
        const list = user.role === 'driver' ? await getMyConsents() : []
        if (!cancelled) {
          setProfile(user)
          setConsents(list)
          setLoadError(null)
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) setLoadError(reason)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function changeConsent(consent: ConsentStatus, grant: boolean) {
    setSavingType(consent.type)
    setActionError(null)
    setMessage('')
    try {
      const list = grant
        ? await grantConsent(consent.type)
        : await revokeConsent(consent.type)
      setConsents(list)
      const title = CONSENT_INFO[consent.type].title
      setMessage(
        grant
          ? `Згоду «${title}» надано.`
          : `Згоду «${title}» відкликано. Це діє на наступні передачі даних.`
      )
    } catch (reason) {
      setActionError(reason)
    } finally {
      setSavingType(null)
    }
  }

  if (loading) {
    return <p className="rm-service-empty">Завантаження профілю…</p>
  }

  if (loadError || !profile) {
    return (
      <ApiErrorMessage
        error={loadError}
        onRetry={() => setReloadKey((key) => key + 1)}
      />
    )
  }

  const sortedConsents = [...consents].sort(
    (a, b) => CONSENT_ORDER.indexOf(a.type) - CONSENT_ORDER.indexOf(b.type)
  )

  return (
    <div className="rm-service-page">
      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>{profile.full_name}</h2>
            <p>Дані облікового запису в системі RoadMap.</p>
          </div>

          <span className="rm-service-count">
            {ROLE_LABELS[profile.role] ?? profile.role}
          </span>
        </div>

        <div className="rm-service-detail-list">
          <div>
            <span>Email</span>
            <strong>{profile.email}</strong>
          </div>

          <div>
            <span>Телефон</span>
            <strong>{profile.phone ?? 'Не вказано'}</strong>
          </div>

          <div>
            <span>Роль</span>
            <strong>{ROLE_LABELS[profile.role] ?? profile.role}</strong>
          </div>

          {profile.service_name && (
            <div>
              <span>Служба</span>
              <strong>{profile.service_name}</strong>
            </div>
          )}

          {profile.contractor_name && (
            <div>
              <span>Підрядник</span>
              <strong>{profile.contractor_name}</strong>
            </div>
          )}
        </div>
      </section>

      {profile.role === 'driver' && (
        <section className="rm-service-card">
          <div className="rm-service-section-heading">
            <div>
              <h2>Мої згоди</h2>
              <p>
                Обов’язкові згоди потрібні, щоб користуватися сервісом.
                Необов’язкові можна вмикати й вимикати будь-коли.{' '}
                <Link to="/privacy">Політика приватності →</Link>
              </p>
            </div>
          </div>

          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: 10,
            }}
          >
            {sortedConsents.map((consent) => {
              const info = CONSENT_INFO[consent.type]
              const state = consentState(consent)
              const saving = savingType === consent.type

              // Обов'язкову згоду не можна відкликати окремо, лише прийняти нову версію
              const canGrant = !consent.active
              const canRevoke = consent.active && !consent.required

              return (
                <li
                  key={consent.type}
                  style={{
                    display: 'flex',
                    gap: 14,
                    alignItems: 'center',
                    padding: '14px 16px',
                    border: '1px solid #d9ecf9',
                    borderRadius: 12,
                    background: consent.active ? '#fff' : '#f8fbfd',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: 0, fontWeight: 600, color: '#1d3557' }}>
                      {info.title}
                      {consent.required && (
                        <small style={{ color: '#d97706', fontWeight: 600 }}>
                          {' '}
                          · обов’язкова
                        </small>
                      )}
                    </p>
                    <p style={{ margin: '4px 0 6px', color: '#56708a', fontSize: 13 }}>
                      {info.text}
                    </p>
                    <span
                      className={`rm-service-status rm-service-status--${state.tone}`}
                    >
                      {state.label}
                    </span>
                  </div>

                  <div style={{ flexShrink: 0 }}>
                    {canGrant && (
                      <button
                        type="button"
                        className="rm-service-primary"
                        onClick={() => changeConsent(consent, true)}
                        disabled={saving}
                      >
                        {saving
                          ? 'Збереження…'
                          : consent.outdated
                            ? 'Прийняти нову версію'
                            : 'Надати згоду'}
                      </button>
                    )}

                    {canRevoke && (
                      <button
                        type="button"
                        className="rm-service-reset"
                        onClick={() => changeConsent(consent, false)}
                        disabled={saving}
                      >
                        {saving ? 'Збереження…' : 'Відкликати'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>

          <ApiErrorMessage error={actionError} />

          {message && (
            <p className="rm-service-complete" role="status">
              {message}
            </p>
          )}
        </section>
      )}
    </div>
  )
}

export default ProfilePage