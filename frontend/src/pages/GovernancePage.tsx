import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'

import ApiErrorMessage from '../components/ApiErrorMessage'
import {
  getAccessPolicies,
  getConsentStats,
  type AccessPolicy,
  type ConsentStats,
  type ConsentType,
} from '../services/roadmapApi'

// Ті самі картки й таблиці, що й у кабінеті служби
import './ServiceDashboardPage.css'

const CONSENT_TITLES: Record<ConsentType, string> = {
  terms: 'Правила користування',
  personal_data: 'Обробка персональних даних',
  media_sharing: 'Передача фото й коментаря',
  contact: 'Контакт для уточнення',
  email_notifications: 'Сповіщення на email',
}

// Колонки матриці доступу - у тому самому порядку, що й табл. 14 звіту
const ROLE_ORDER = [
  'driver',
  'dispatcher',
  'police',
  'contractor',
  'admin',
  'data_governance',
]

const ROLE_LABELS: Record<string, string> = {
  driver: 'Водій',
  dispatcher: 'Диспетчер',
  police: 'Поліція',
  contractor: 'Підрядник',
  admin: 'Адмін',
  data_governance: 'Data Governance',
}

// Назви дій простими словами: «ресурс.дія» -> текст
const PERMISSION_LABELS: Record<string, string> = {
  'map.view': 'Переглядати карту',
  'report.create': 'Створити заявку',
  'report.confirm': 'Підтвердити заявку («Теж бачу»)',
  'report.rate': 'Оцінити результат',
  'report.view_own': 'Переглядати заявки',
  'report.view_internal': 'Бачити службові поля заявки',
  'report.view_history': 'Переглядати історію статусів',
  'report.view_author': 'Бачити автора (псевдонім)',
  'report.reveal_contact': 'Розкрити контакт автора',
  'report.change_status': 'Змінювати статус',
  'report.mark_suspicious': 'Позначати заявку як підозрілу',
  'photo.view_original': 'Переглядати оригінали фото',
  'incident.create': 'Створити інцидент',
  'work.assign': 'Призначати підрядника',
  'work.view': 'Переглядати об’єкти ремонту',
  'work.update_progress': 'Оновлювати прогрес робіт',
  'reference.manage': 'Керувати довідниками',
  'access_policy.view': 'Переглядати політики доступу',
  'access_policy.manage': 'Змінювати політики доступу',
  'consent.manage': 'Надавати й відкликати свої згоди',
  'consent.view': 'Переглядати статистику згод',
  'audit.view': 'Переглядати журнал аудиту',
  'analytics.view': 'Переглядати аналітику',
  'analytics.export': 'Експортувати аналітику (CSV)',
}

const SCOPE_LABELS: Record<AccessPolicy['scope'], string> = {
  own: 'свої',
  service: 'служба',
  all: 'усі',
  public: 'публ.',
}

function percent(part: number, total: number): number {
  return total ? Math.round((part / total) * 100) : 0
}

// Кабінет Data Governance (п. 3.4, 3.5, 3.8): статистика згод водіїв
// (GET /consents/stats), матриця доступу (GET /admin/access-policies)
// і перехід до журналу аудиту.
function GovernancePage() {
  const [stats, setStats] = useState<ConsentStats[]>([])
  const [policies, setPolicies] = useState<AccessPolicy[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [roleFilter, setRoleFilter] = useState('all')

  useEffect(() => {
    let cancelled = false
    Promise.all([getConsentStats(), getAccessPolicies()])
      .then(([consentStats, accessPolicies]) => {
        if (!cancelled) {
          setStats(consentStats)
          setPolicies(accessPolicies)
          setError(null)
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Ролі, які є в політиках: спочатку відомі в порядку табл. 14, потім решта
  const roles = useMemo(() => {
    const present = new Set(policies.map((policy) => policy.role))
    const known = ROLE_ORDER.filter((role) => present.has(role))
    const other = [...present].filter((role) => !ROLE_ORDER.includes(role)).sort()
    return [...known, ...other]
  }, [policies])

  // Рядок матриці = дія, клітинка = область дії для ролі
  const matrix = useMemo(() => {
    const rows = new Map<string, Map<string, AccessPolicy>>()
    for (const policy of policies) {
      const key = `${policy.resource}.${policy.action}`
      if (!rows.has(key)) rows.set(key, new Map())
      rows.get(key)!.set(policy.role, policy)
    }
    return [...rows.entries()]
      .filter(([, byRole]) => roleFilter === 'all' || byRole.has(roleFilter))
      .sort(([a], [b]) => a.localeCompare(b))
  }, [policies, roleFilter])

  const optional = stats.filter((item) => !item.required)
  const driversWithAccount =
    stats.find((item) => item.type === 'personal_data')?.active ?? 0
  const revokedTotal = stats.reduce((sum, item) => sum + item.revoked, 0)
  const outdatedTotal = stats.reduce((sum, item) => sum + item.outdated, 0)

  if (loading) {
    return <p className="rm-service-empty">Завантаження даних…</p>
  }

  if (error) {
    return (
      <ApiErrorMessage
        error={error}
        onRetry={() => setReloadKey((key) => key + 1)}
      />
    )
  }

  return (
    <div className="rm-service-page">
      <div className="rm-service-stats">
        <div className="rm-service-stat">
          <span>Водії зі згодою</span>
          <strong>{driversWithAccount}</strong>
          <small>Чинна згода на обробку даних</small>
        </div>

        {optional.map((item) => (
          <div className="rm-service-stat" key={item.type}>
            <span>{CONSENT_TITLES[item.type]}</span>
            <strong>{percent(item.active, driversWithAccount)}%</strong>
            <small>
              {item.active} з {driversWithAccount} водіїв
            </small>
          </div>
        ))}

        <div className="rm-service-stat">
          <span>Відкликано</span>
          <strong>{revokedTotal}</strong>
          <small>Згод відкликано водіями</small>
        </div>
      </div>

      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>Згоди водіїв</h2>
            <p>
              Знеособлена статистика: лише кількість, без імен і email.
              {outdatedTotal > 0 &&
                ` ${outdatedTotal} згод прийнято за старою версією тексту.`}
            </p>
          </div>
        </div>

        <div className="rm-service-table-wrap">
          <table className="rm-service-table">
            <thead>
              <tr>
                <th>Згода</th>
                <th>Тип</th>
                <th>Чинні</th>
                <th>Відкликані</th>
                <th>Стара версія тексту</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((item) => (
                <tr key={item.type}>
                  <td>{CONSENT_TITLES[item.type] ?? item.type}</td>
                  <td>{item.required ? 'Обов’язкова' : 'Необов’язкова'}</td>
                  <td>{item.active}</td>
                  <td>{item.revoked}</td>
                  <td>{item.outdated}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>Політики доступу</h2>
            <p>
              Хто що може робити в системі. Риска (-) означає, що доступ
              заборонено; * - кожна така дія записується в журнал аудиту.
            </p>
          </div>

          <span className="rm-service-count">{policies.length} правил</span>
        </div>

        <div className="rm-service-filters">
          <label>
            Роль
            <select
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
            >
              <option value="all">Усі ролі</option>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role] ?? role}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="rm-service-table-wrap">
          <table className="rm-service-table">
            <thead>
              <tr>
                <th>Дія</th>
                {roles.map((role) => (
                  <th key={role}>{ROLE_LABELS[role] ?? role}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.map(([key, byRole]) => (
                <tr key={key}>
                  <td title={key}>{PERMISSION_LABELS[key] ?? key}</td>
                  {roles.map((role) => {
                    const policy = byRole.get(role)
                    return (
                      <td
                        key={role}
                        style={{
                          color: policy ? '#1d3557' : '#b6c4d1',
                          fontWeight: policy ? 600 : 400,
                          background:
                            roleFilter === role ? '#f3faff' : undefined,
                        }}
                      >
                        {policy
                          ? `${SCOPE_LABELS[policy.scope]}${policy.log_access ? '*' : ''}`
                          : '-'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="rm-service-empty">
          Області дії: свої - лише власні записи, служба - записи своєї
          служби, усі - усі записи, публ. - публічні дані.
        </p>
      </section>

      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>Журнал аудиту</h2>
            <p>
              Хто, коли й які дані передав, отримав або змінив: входи,
              зміни статусів, надання й відкликання згод, відмови в доступі.
            </p>
          </div>

          <Link to="/audit" className="rm-service-primary">
            Відкрити журнал аудиту →
          </Link>
        </div>
      </section>
    </div>
  )
}

export default GovernancePage