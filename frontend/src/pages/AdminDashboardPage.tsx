import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'

import type { RoadEventStatus } from '../data/mapEvents'
import {
  assignContractor,
  createProblemType,
  getAccessPolicies,
  getContractors,
  getPendingWork,
  getProblemTypes,
  getProfile,
  getQueue,
  getRoutingRules,
  getWorkOrders,
  type AccessPolicy,
  type Contractor,
  type Priority,
  type ProblemType,
  type QueueItem,
  type RoutingRule,
  type WorkOrder,
} from '../services/roadmapApi'

import './ServiceDashboardPage.css'

const ALL_STATUSES: RoadEventStatus[] = [
  'new',
  'accepted',
  'in_progress',
  'done',
  'resolved',
  'rejected',
]

const statusLabels: Record<RoadEventStatus, string> = {
  new: 'Нова',
  accepted: 'Прийнята',
  in_progress: 'В роботі',
  done: 'Виконана',
  resolved: 'Усунена',
  rejected: 'Відхилена',
}

const priorityLabels: Record<Priority, string> = {
  critical: 'Критичний',
  high: 'Високий',
  medium: 'Середній',
  low: 'Низький',
}

// Підрядника можна призначити лише на «Прийняту» або «В роботі» заявку
const ASSIGNABLE: RoadEventStatus[] = ['accepted', 'in_progress']

function priorityClass(priority: Priority): string {
  return priority
}

function formatDate(value: string | null): string {
  if (!value) return '–'
  return new Date(value).toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

// Поля форми призначення (форма використовує стилі блоку з кабінету служби)
const fieldStyle = {
  display: 'block',
  width: '100%',
  maxWidth: 360,
  minHeight: 42,
  marginBottom: 13,
  padding: '9px 12px',
  border: '1px solid #c9e4f6',
  borderRadius: 9,
  background: '#ffffff',
  color: '#264e6d',
  font: 'inherit',
  fontSize: 13,
} as const

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

// Панель адміністратора: заявки, підрядники, довідники, RBAC та аудит.
function AdminDashboardPage() {
  // Перевірка ролі перед завантаженням адміністративних даних.
  // Бекенд незалежно перевіряє права на всіх захищених ендпоінтах.
  const [access, setAccess] = useState<'checking' | 'allowed' | 'denied' | 'error'>('checking')
  const [accessError, setAccessError] = useState('')

  const [problemTypes, setProblemTypes] = useState<ProblemType[]>([])
  const [routingRules, setRoutingRules] = useState<RoutingRule[]>([])
  const [accessPolicies, setAccessPolicies] = useState<AccessPolicy[]>([])
  const [referenceLoading, setReferenceLoading] = useState(true)
  const [typesError, setTypesError] = useState('')
  const [routingError, setRoutingError] = useState('')
  const [policiesError, setPoliciesError] = useState('')

  const [typeCode, setTypeCode] = useState('')
  const [typeName, setTypeName] = useState('')
  const [typeIcon, setTypeIcon] = useState('')
  const [typeColor, setTypeColor] = useState('#2E96D1')
  const [typeSaving, setTypeSaving] = useState(false)
  const [typeFormError, setTypeFormError] = useState('')
  const [typeMessage, setTypeMessage] = useState('')

  const [reports, setReports] = useState<QueueItem[]>([])
  const [works, setWorks] = useState<WorkOrder[]>([])
  // Список «Очікує підрядника» (GET /work-orders/pending, KAN-122)
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set())
  const [contractors, setContractors] = useState<Contractor[]>([])
  const [contractorsError, setContractorsError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const [statusFilter, setStatusFilter] = useState('open')
  const [search, setSearch] = useState('')
  const [onlyUnassigned, setOnlyUnassigned] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)

  // Форма призначення
  const [contractorId, setContractorId] = useState('')
  const [deadline, setDeadline] = useState('')
  const [scope, setScope] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  // Панель заявки під таблицею: прокручуємо до неї після вибору рядка
  const detailsRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let active = true
    getProfile()
      .then((profile) => {
        if (active) setAccess(profile.role === 'admin' ? 'allowed' : 'denied')
      })
      .catch((reason: Error) => {
        if (!active) return
        setAccessError(reason.message)
        setAccess('error')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (access !== 'allowed') return
    let cancelled = false
    getContractors()
      .then((items) => { if (!cancelled) setContractors(items) })
      .catch((reason: Error) => {
        if (!cancelled) setContractorsError(reason.message)
      })
    return () => { cancelled = true }
  }, [access])

  // Кожен довідник завантажується незалежно, щоб помилка в одному
  // не приховувала інші два розділи.
  useEffect(() => {
    if (access !== 'allowed') return
    let cancelled = false
    Promise.allSettled([getProblemTypes(), getRoutingRules(), getAccessPolicies()])
      .then(([types, rules, policies]) => {
        if (cancelled) return
        if (types.status === 'fulfilled') setProblemTypes(types.value)
        else setTypesError(String((types.reason as Error)?.message ?? 'Не вдалося отримати типи проблем.'))

        if (rules.status === 'fulfilled') setRoutingRules(rules.value)
        else setRoutingError(String((rules.reason as Error)?.message ?? 'Не вдалося отримати правила маршрутизації.'))

        if (policies.status === 'fulfilled') setAccessPolicies(policies.value)
        else setPoliciesError(String((policies.reason as Error)?.message ?? 'Не вдалося отримати політики доступу.'))
        setReferenceLoading(false)
      })
    return () => { cancelled = true }
  }, [access])

  useEffect(() => {
    if (access !== 'allowed') return
    let cancelled = false
    Promise.all([
      getQueue(ALL_STATUSES, 100),
      getWorkOrders(undefined, 100),
      getPendingWork(100),
    ])
      .then(([page, orders, pending]) => {
        if (!cancelled) {
          setReports(page.items)
          setWorks(orders)
          setPendingIds(new Set(pending.map((item) => item.id)))
        }
      })
      .catch((reason: Error) => {
        if (!cancelled) setLoadError(reason.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [access, reloadKey])

  // Підрядник і строк для кожної заявки (з GET /work-orders)
  const workByReport = useMemo(
    () => new Map(works.map((work) => [work.id, work])),
    [works]
  )

  const filteredReports = useMemo(() => {
    const query = search.trim().toLowerCase()

    return reports.filter((report) => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'open'
          ? !['resolved', 'rejected'].includes(report.status)
          : report.status === statusFilter)

      const matchesSearch =
        !query ||
        report.problem_label.toLowerCase().includes(query) ||
        (report.address ?? '').toLowerCase().includes(query) ||
        (report.service ?? '').toLowerCase().includes(query) ||
        String(report.number).includes(query)

      const matchesAssigned = !onlyUnassigned || pendingIds.has(report.id)

      return matchesStatus && matchesSearch && matchesAssigned
    })
  }, [reports, search, statusFilter, onlyUnassigned, pendingIds])


  const selectedReport =
    filteredReports.find((report) => report.id === selectedId) ??
    filteredReports[0]

  const selectedWork = selectedReport
    ? workByReport.get(selectedReport.id)
    : undefined

  const newCount = reports.filter((r) => r.status === 'new').length
  const waitingContractor = pendingIds.size

  const doneCount = reports.filter((r) => r.status === 'done').length
  const overdueCount = works.filter((w) => w.is_overdue).length

  function selectReport(report: QueueItem) {
    setSelectedId(report.id)
    const work = workByReport.get(report.id)
    setContractorId(work?.contractor_id ? String(work.contractor_id) : '')
    setDeadline(work?.deadline ?? '')
    setScope('')
    setError('')
    setMessage('')
    window.setTimeout(() =>
      detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    )
  }

  async function assign() {
    if (!selectedReport) return

    if (!contractorId) {
      setError('Оберіть підрядника.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      setError('Вкажіть кінцевий строк робіт.')
      return
    }
    if (deadline < todayIso()) {
      setError('Строк не може бути в минулому.')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')
    try {
      const work = await assignContractor({
        request_id: selectedReport.id,
        contractor_id: Number(contractorId),
        deadline,
        scope: scope.trim() || undefined,
      })
      setSelectedId(selectedReport.id)
      setMessage(
        `Заявку №${work.number} призначено: ${work.contractor_name}, ` +
          `строк до ${formatDate(work.deadline)}.`
      )
      setScope('')
      // Щоб щойно призначена заявка не зникла зі списку
      setOnlyUnassigned(false)
      setReloadKey((key) => key + 1)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function submitProblemType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (typeSaving || access !== 'allowed') return

    const code = typeCode.trim()
    const name = typeName.trim()
    const icon = typeIcon.trim()
    const color = typeColor.trim()

    if (!/^[a-z][a-z0-9_]{1,49}$/.test(code)) {
      setTypeFormError('Код: 2–50 символів, маленькі латинські літери, цифри або _. Перший символ – літера.')
      return
    }
    if (name.length < 2 || name.length > 100) {
      setTypeFormError('Назва повинна містити від 2 до 100 символів.')
      return
    }
    if (icon.length < 1 || icon.length > 50 || !/^#[\da-fA-F]{6}$/.test(color)) {
      setTypeFormError('Перевірте назву іконки та колір.')
      return
    }

    setTypeSaving(true)
    setTypeFormError('')
    setTypeMessage('')
    try {
      const created = await createProblemType({ code, name, icon, color })
      setProblemTypes((items) => [...items, created])
      setTypeCode('')
      setTypeName('')
      setTypeIcon('')
      setTypeMessage(`Тип проблеми «${created.name}» додано.`)
    } catch (reason) {
      setTypeFormError((reason as Error).message || 'Не вдалося додати тип проблеми.')
    } finally {
      setTypeSaving(false)
    }
  }

  const canAssign =
    selectedReport && ASSIGNABLE.includes(selectedReport.status)

  if (access !== 'allowed') {
    return (
      <div className="rm-service-page">
        {access === 'checking' && <p className="rm-service-notice">Перевірка прав доступу…</p>}
        {access === 'denied' && (
          <p className="rm-service-error" role="alert">
            Доступ до панелі адміністратора мають лише користувачі з роллю «Адміністратор».
          </p>
        )}
        {access === 'error' && <p className="rm-service-error" role="alert">{accessError}</p>}
      </div>
    )
  }

  return (
    <div className="rm-service-page">
      <div className="rm-service-stats">
        <div className="rm-service-stat">
          <span>Усього заявок</span>
          <strong>{reports.length}</strong>
          <small>Усі служби міста</small>
        </div>

        <div className="rm-service-stat">
          <span>Нові</span>
          <strong>{newCount}</strong>
          <small>Чекають на службу</small>
        </div>

        <div className="rm-service-stat">
          <span>Очікує підрядника</span>
          <strong>{waitingContractor}</strong>
          <small>Служба обрала «Потребує підрядника»</small>

        </div>

        <div className="rm-service-stat">
          <span>На перевірці</span>
          <strong>{doneCount}</strong>
          <small>Підрядник здав роботи</small>
        </div>

        <div className="rm-service-stat">
          <span>Прострочені роботи</span>
          <strong>{overdueCount}</strong>
          <small>Строк підрядника минув</small>
        </div>
      </div>

      <nav aria-label="Розділи адміністратора" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '0 0 22px' }}>
        <a href="#admin-problem-types" className="rm-service-reset">Типи проблем</a>
        <a href="#admin-routing-rules" className="rm-service-reset">Маршрутизація</a>
        <a href="#admin-access-policies" className="rm-service-reset">Права доступу (RBAC)</a>
        <Link to="/audit" className="rm-service-reset">Журнал аудиту</Link>
      </nav>

      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>Усі заявки</h2>
            <p>
              Оберіть заявку, щоб призначити підрядника.{' '}
              <Link to="/audit">Журнал аудиту →</Link>
            </p>
          </div>

          <span className="rm-service-count">
            {filteredReports.length} із {reports.length}
          </span>
        </div>

        <div className="rm-service-filters">
          <label>
            Пошук
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Тип, адреса, служба або номер..."
            />
          </label>

          <label>
            Статус
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="open">Відкриті</option>
              <option value="all">Усі статуси</option>
              {ALL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabels[status]}
                </option>
              ))}
            </select>
          </label>

          <label>
            Підрядник
            <select
              value={onlyUnassigned ? 'none' : 'all'}
              onChange={(event) =>
                setOnlyUnassigned(event.target.value === 'none')
              }
            >
              <option value="all">Усі заявки</option>
              <option value="none">Очікує підрядника</option>
            </select>
          </label>

          <button
            type="button"
            className="rm-service-reset"
            onClick={() => {
              setSearch('')
              setStatusFilter('open')
              setOnlyUnassigned(false)
            }}
          >
            Скинути
          </button>
        </div>

        {loading && <p className="rm-service-empty">Завантаження заявок…</p>}

        {loadError && (
          <p className="rm-service-error" role="alert">
            {loadError}
          </p>
        )}

        {!loading && !loadError && (
          <div className="rm-service-table-wrap">
            <table className="rm-service-table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Проблема</th>
                  <th>Адреса</th>
                  <th>Служба</th>
                  <th>Пріоритет</th>
                  <th>Статус</th>
                  <th>Підрядник</th>
                  <th>Створено</th>
                </tr>
              </thead>

              <tbody>
                {filteredReports.map((report) => {
                  const work = workByReport.get(report.id)
                  return (
                    <tr
                      key={report.id}
                      className={
                        selectedReport?.id === report.id ? 'selected' : ''
                      }
                      onClick={() => selectReport(report)}
                    >
                      <td>№{report.number}</td>
                      <td>
                        <button
                          type="button"
                          className="rm-service-row-link"
                          onClick={() => selectReport(report)}
                        >
                          {report.problem_label}
                        </button>
                      </td>
                      <td>{report.address ?? 'Адресу не вказано'}</td>
                      <td>{report.service ?? '–'}</td>
                      <td>
                        <span
                          className={
                            `rm-service-priority ` +
                            `rm-service-priority--${priorityClass(report.priority)}`
                          }
                        >
                          {priorityLabels[report.priority]}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            `rm-service-status ` +
                            `rm-service-status--${report.status}`
                          }
                        >
                          {statusLabels[report.status]}
                        </span>
                      </td>
                      <td
                        style={
                          work?.is_overdue
                            ? { color: '#d32f2f', fontWeight: 600 }
                            : undefined
                        }
                      >
                        {work?.contractor_name ?? '–'}
                        {work?.is_overdue && ' ⚠'}
                      </td>
                      <td>{formatDate(report.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {filteredReports.length === 0 && (
              <p className="rm-service-empty">
                За вибраними фільтрами заявок немає.
              </p>
            )}
          </div>
        )}
      </section>

      {selectedReport && (
        <section className="rm-service-card" ref={detailsRef}>
          <div className="rm-service-section-heading">
            <div>
              <h2>Заявка №{selectedReport.number}</h2>
              <p>
                {selectedReport.problem_label} ·{' '}
                <Link to={`/reports/${selectedReport.id}`}>
                  Відкрити повну картку з фото та історією →
                </Link>
              </p>
            </div>

            <span
              className={
                `rm-service-status ` +
                `rm-service-status--${selectedReport.status}`
              }
            >
              {statusLabels[selectedReport.status]}
            </span>
          </div>

          <div className="rm-service-detail-list">
            <div>
              <span>Адреса</span>
              <strong>{selectedReport.address ?? 'Адресу не вказано'}</strong>
            </div>

            <div>
              <span>Служба</span>
              <strong>{selectedReport.service ?? '–'}</strong>
            </div>

            <div>
              <span>Пріоритет</span>
              <strong>{priorityLabels[selectedReport.priority]}</strong>
            </div>

            <div>
              <span>Підрядник</span>
              <strong>{selectedWork?.contractor_name ?? 'Не призначено'}</strong>
            </div>

            {selectedWork && (
              <>
                <div>
                  <span>Кінцевий строк</span>
                  <strong>
                    {formatDate(selectedWork.deadline)}
                    {selectedWork.is_overdue && ' (прострочено)'}
                  </strong>
                </div>

                <div>
                  <span>Прогрес підрядника</span>
                  <strong>{selectedWork.progress_percent ?? 0} %</strong>
                </div>
              </>
            )}
          </div>

          <h3>Призначення підрядника</h3>

          {contractorsError && (
            <p className="rm-service-error" role="alert">{contractorsError}</p>
          )}

          {!canAssign && (
            <p className="rm-service-empty">
              Підрядника можна призначити лише на заявку зі статусом
              «Прийнята» або «В роботі». Спочатку служба має прийняти заявку.
            </p>
          )}

          {canAssign && (
            <div
              className="rm-service-reject-form"
              style={{ borderColor: '#cce7f8', background: '#f5fbff' }}
            >
              <label htmlFor="admin-contractor">Підрядник</label>
              <select
                id="admin-contractor"
                value={contractorId}
                onChange={(event) => setContractorId(event.target.value)}
                style={fieldStyle}
              >
                <option value="">– оберіть підрядника –</option>
                {contractors.map((contractor) => (
                  <option key={contractor.id} value={contractor.id}>
                    {contractor.name}
                  </option>
                ))}
              </select>

              <label htmlFor="admin-deadline">Кінцевий строк робіт</label>
              <input
                id="admin-deadline"
                type="date"
                min={todayIso()}
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
                style={fieldStyle}
              />

              <label htmlFor="admin-scope">Обсяг робіт (необов'язково)</label>
              <textarea
                id="admin-scope"
                rows={2}
                maxLength={300}
                value={scope}
                onChange={(event) => setScope(event.target.value)}
                placeholder="Наприклад: ямковий ремонт, 12 м²"
              />

              <div className="rm-service-actions">
                <button
                  type="button"
                  className="rm-service-primary"
                  onClick={assign}
                  disabled={saving}
                >
                  {saving
                    ? 'Збереження…'
                    : selectedWork
                      ? 'Змінити підрядника або строк'
                      : 'Призначити підрядника'}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="rm-service-error" role="alert">
              {error}
            </p>
          )}

          {message && (
            <p className="rm-service-complete" role="status">
              {message}
            </p>
          )}
        </section>
      )}

      <section id="admin-problem-types" className="rm-service-card" style={{ marginTop: 22 }}>
        <div className="rm-service-section-heading">
          <div>
            <h2>Типи проблем</h2>
            <p>Перегляд категорій та додавання нового типу дорожньої проблеми.</p>
          </div>
          {!referenceLoading && !typesError && (
            <span className="rm-service-count">{problemTypes.length} типів</span>
          )}
        </div>

        {referenceLoading && <p className="rm-service-empty">Завантаження типів проблем…</p>}
        {typesError && <p className="rm-service-error" role="alert">{typesError}</p>}
        {!referenceLoading && !typesError && (
          <div className="rm-service-table-wrap">
            <table className="rm-service-table" style={{ minWidth: 550 }}>
              <thead><tr><th>Код</th><th>Назва</th><th>Іконка</th><th>Колір</th></tr></thead>
              <tbody>
                {[...problemTypes].sort((a, b) => a.name.localeCompare(b.name, 'uk')).map((type) => (
                  <tr key={type.id} style={{ cursor: 'default' }}>
                    <td><code>{type.code}</code></td>
                    <td>{type.name}</td>
                    <td>{type.icon}</td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span aria-hidden="true" style={{ background: type.color, width: 17, height: 17, borderRadius: 5, border: '1px solid #d9e7f2', display: 'inline-block' }} />
                        {type.color}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {problemTypes.length === 0 && <p className="rm-service-empty">Типів проблем поки немає.</p>}
          </div>
        )}

        <h3>Додати тип проблеми</h3>
        <form onSubmit={submitProblemType} style={{ padding: 18, background: '#f5fbff', border: '1px solid #cce7f8', borderRadius: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
            <label style={{ color: '#6788a5', fontSize: 12, fontWeight: 700 }} htmlFor="admin-type-code">
              Код *
              <input id="admin-type-code" type="text" value={typeCode} onChange={(e) => setTypeCode(e.target.value)}
                placeholder="open_manhole" maxLength={50} required pattern="[a-z][a-z0-9_]{1,49}"
                title="Від 2 до 50 символів: маленькі латинські літери, цифри та _"
                style={{ ...fieldStyle, marginTop: 7, marginBottom: 0 }} />
            </label>
            <label style={{ color: '#6788a5', fontSize: 12, fontWeight: 700 }} htmlFor="admin-type-name">
              Назва *
              <input id="admin-type-name" type="text" value={typeName} onChange={(e) => setTypeName(e.target.value)}
                placeholder="Відкритий люк" minLength={2} maxLength={100} required
                style={{ ...fieldStyle, marginTop: 7, marginBottom: 0 }} />
            </label>
            <label style={{ color: '#6788a5', fontSize: 12, fontWeight: 700 }} htmlFor="admin-type-icon">
              Іконка *
              <input id="admin-type-icon" type="text" value={typeIcon} onChange={(e) => setTypeIcon(e.target.value)}
                placeholder="manhole" maxLength={50} required
                style={{ ...fieldStyle, marginTop: 7, marginBottom: 0 }} />
            </label>
            <label style={{ color: '#6788a5', fontSize: 12, fontWeight: 700 }} htmlFor="admin-type-color">
              Колір *
              <input id="admin-type-color" type="color" value={typeColor} onChange={(e) => setTypeColor(e.target.value)}
                aria-label="Колір типу проблеми" required
                style={{ display: 'block', height: 42, width: 90, marginTop: 7, border: '1px solid #c9e4f6', borderRadius: 9, background: '#fff', padding: 4, cursor: 'pointer' }} />
            </label>
          </div>
          {typeFormError && <p className="rm-service-error" role="alert">{typeFormError}</p>}
          {typeMessage && <p className="rm-service-complete" role="status">{typeMessage}</p>}
          <div className="rm-service-actions" style={{ marginTop: 17 }}>
            <button type="submit" className="rm-service-primary" disabled={typeSaving}>
              {typeSaving ? 'Додавання…' : 'Додати тип проблеми'}
            </button>
          </div>
        </form>
      </section>

      <section id="admin-routing-rules" className="rm-service-card" style={{ marginTop: 22 }}>
        <div className="rm-service-section-heading">
          <div>
            <h2>Правила маршрутизації</h2>
            <p>Налаштовані правила розподілу заявок між службами. Перегляд без редагування.</p>
          </div>
          {!referenceLoading && !routingError && <span className="rm-service-count">{routingRules.length} правил</span>}
        </div>
        {referenceLoading && <p className="rm-service-empty">Завантаження правил…</p>}
        {routingError && <p className="rm-service-error" role="alert">{routingError}</p>}
        {!referenceLoading && !routingError && (
          <div className="rm-service-table-wrap">
            <table className="rm-service-table" style={{ minWidth: 790 }}>
              <thead>
                <tr><th>Тип проблеми</th><th>Служба</th><th>Отримувач копії</th><th>Початковий пріоритет</th><th>Стан</th></tr>
              </thead>
              <tbody>
                {routingRules.map((rule) => (
                  <tr key={rule.id} style={{ cursor: 'default' }}>
                    <td>{rule.problem_type}</td>
                    <td>{rule.service}</td>
                    <td>{rule.copy_service ?? '–'}</td>
                    <td><span className={`rm-service-priority rm-service-priority--${rule.initial_priority}`}>{priorityLabels[rule.initial_priority]}</span></td>
                    <td>{rule.is_active ? 'Активне' : 'Неактивне'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {routingRules.length === 0 && <p className="rm-service-empty">Правил маршрутизації поки немає.</p>}
          </div>
        )}
      </section>

      <section id="admin-access-policies" className="rm-service-card" style={{ marginTop: 22 }}>
        <div className="rm-service-section-heading">
          <div>
            <h2>Політики доступу (RBAC)</h2>
            <p>Права ролей на ресурси системи. Перегляд без редагування.</p>
          </div>
          {!referenceLoading && !policiesError && <span className="rm-service-count">{accessPolicies.length} правил</span>}
        </div>
        {referenceLoading && <p className="rm-service-empty">Завантаження прав доступу…</p>}
        {policiesError && <p className="rm-service-error" role="alert">{policiesError}</p>}
        {!referenceLoading && !policiesError && (
          <div className="rm-service-table-wrap">
            <table className="rm-service-table" style={{ minWidth: 790 }}>
              <thead>
                <tr><th>Роль</th><th>Ресурс</th><th>Дія</th><th>Область доступу</th><th>Журналювання</th></tr>
              </thead>
              <tbody>
                {accessPolicies.map((policy, index) => (
                  <tr key={`${policy.role}-${policy.resource}-${policy.action}-${policy.scope}-${index}`} style={{ cursor: 'default' }}>
                    <td>{policy.role}</td>
                    <td>{policy.resource}</td>
                    <td>{policy.action}</td>
                    <td>{policy.scope === 'own' ? 'Власні' : policy.scope === 'service' ? 'Служба' : policy.scope === 'all' ? 'Усі' : 'Публічні'}</td>
                    <td>{policy.log_access ? 'Так' : 'Ні'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {accessPolicies.length === 0 && <p className="rm-service-empty">Політик доступу поки немає.</p>}
          </div>
        )}
        <p style={{ marginTop: 18 }}><Link to="/audit">Перейти до журналу аудиту →</Link></p>
      </section>
    </div>
  )
}

export default AdminDashboardPage
