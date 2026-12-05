import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'

import type { RoadEventStatus } from '../data/mapEvents'
import {
  changeStatus,
  getQueue,
  getReport,
  getPhotoUrl,
  getServices,
  redirectReport,
  type Priority,
  type QueueItem,
  type ServiceInfo,
} from '../services/roadmapApi'

import 'leaflet/dist/leaflet.css'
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

const priorityOrder: Record<Priority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}

// Текст кнопки для кожного переходу (крім відхилення - для нього окрема форма)
const actionLabels: Partial<Record<RoadEventStatus, string>> = {
  accepted: 'Прийняти заявку',
  in_progress: 'Почати роботи',
  resolved: 'Позначити як усунену',
}

function priorityClass(priority: Priority): string {
  return priority
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

type ServiceEvidencePhoto = {
  id: number
  kind: 'after' | 'act'
  mimeType: string
  src: string | null
}

type ServiceEvidence = {
  reportId: number
  reloadKey: number
  loading: boolean
  photos: ServiceEvidencePhoto[]
  error: string
}

function ServiceDashboardPage() {
  // Черга служби з бекенду (GET /queue): лише заявки своєї служби й копії
  const [reports, setReports] = useState<QueueItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [selectedId, setSelectedId] = useState<number | null>(null)
  // KAN-126: докази виконання в картці обраної заявки
  const [evidence, setEvidence] = useState<ServiceEvidence | null>(null)

  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('open')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [sortBy, setSortBy] = useState('priority')

  const [comment, setComment] = useState('')
  const [deadline, setDeadline] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectForm, setShowRejectForm] = useState(false)
  // Перенаправлення іншій службі (UC-02, A1)
  const [services, setServices] = useState<ServiceInfo[]>([])
  const [showRedirectForm, setShowRedirectForm] = useState(false)
  const [redirectServiceId, setRedirectServiceId] = useState('')
  const [redirectComment, setRedirectComment] = useState('')
  // Спосіб усунення під час прийняття (UC-02, крок 3): власними силами чи підрядник
  const [needsContractor, setNeedsContractor] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  // Лічильник оновлень: після зміни статусу збільшуємо його, і черга завантажується знову
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getQueue(ALL_STATUSES, 100)
      .then((page) => {
        if (!cancelled) {
          setReports(page.items)
          setLoadError('')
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
  }, [reloadKey])

  // Довідник служб для перенаправлення (GET /services)
  useEffect(() => {
    getServices()
      .then(setServices)
      .catch(() => undefined)
  }, [])

  // Типи проблем, які є в черзі служби
  const typeOptions = useMemo(() => {
    const options = new Map<string, string>()
    reports.forEach((report) => options.set(report.problem_type, report.problem_label))
    return [...options.entries()]
  }, [reports])

  const filteredReports = useMemo(() => {
    const result = reports.filter((report) => {
      const isOpen = !['resolved', 'rejected'].includes(report.status)
      return (
        (typeFilter === 'all' || report.problem_type === typeFilter) &&
        (statusFilter === 'all' ||
          (statusFilter === 'open' && isOpen) ||
          report.status === statusFilter) &&
        (priorityFilter === 'all' || report.priority === priorityFilter)
      )
    })

    result.sort((a, b) => {
      if (sortBy === 'priority') {
        const difference = priorityOrder[a.priority] - priorityOrder[b.priority]
        if (difference !== 0) return difference
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      }

      if (sortBy === 'oldest') {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      }

      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })

    return result
  }, [reports, typeFilter, statusFilter, priorityFilter, sortBy])

  const selectedReport =
    filteredReports.find((report) => report.id === selectedId) ?? filteredReports[0]
  const selectedReportId = selectedReport?.id ?? null

  // Фото «після» та акт беруться з повної картки заявки. Доступ до файлів
  // захищений токеном, тому завантажуємо їх через наявний getPhotoUrl().
  useEffect(() => {
    if (selectedReportId === null) return

    let active = true
    const temporaryUrls: string[] = []
    const reportId = selectedReportId

    async function loadEvidence() {
      try {
        const details = await getReport(reportId)
        if (!active) return

        const relatedPhotos = details.photos.filter(
          (photo) => photo.kind === 'after' || photo.kind === 'act',
        )
        const photos: ServiceEvidencePhoto[] = await Promise.all(
          relatedPhotos.map(async (photo) => {
            const kind: ServiceEvidencePhoto['kind'] = photo.kind === 'act' ? 'act' : 'after'
            try {
              const src = await getPhotoUrl(photo)
              // Запит міг завершитися вже після перемикання заявки.
              if (!active && src.startsWith('blob:')) URL.revokeObjectURL(src)
              else if (src.startsWith('blob:')) temporaryUrls.push(src)
              return { id: photo.id, kind, mimeType: photo.mime_type, src: active ? src : null }
            } catch {
              // Один недоступний файл не повинен приховувати інші.
              return { id: photo.id, kind, mimeType: photo.mime_type, src: null }
            }
          }),
        )

        if (active) setEvidence({ reportId, reloadKey, loading: false, photos, error: '' })
      } catch (reason) {
        if (active) {
          setEvidence({
            reportId,
            reloadKey,
            loading: false,
            photos: [],
            error: (reason as Error).message || 'Не вдалося отримати матеріали заявки.',
          })
        }
      }
    }

    void loadEvidence()
    return () => {
      active = false
      temporaryUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [selectedReportId, reloadKey])

  function clearForm() {
    setShowRejectForm(false)
    setRejectReason('')
    setShowRedirectForm(false)
    setRedirectServiceId('')
    setRedirectComment('')
    setNeedsContractor(false)
    setComment('')
    setDeadline('')
    setError('')
  }

  function selectReport(id: number) {
    if (selectedReportId !== id) setEvidence(null)
    setSelectedId(id)
    setMessage('')
    clearForm()
  }

  // Зміна статусу через бекенд (PATCH /reports/{id}/status): правила переходів
  // перевіряє сервер, а водій отримує сповіщення
  async function submitStatus(status: RoadEventStatus) {
    if (!selectedReport) return

    // UI не дозволяє підтверджувати усунення без фото «після».
    // Перевірка переходів статусів залишається також на сервері.
    if (status === 'resolved') {
      const currentEvidence =
        evidence?.reportId === selectedReport.id && evidence.reloadKey === reloadKey
          ? evidence
          : null
      if (selectedReport.needs_contractor && selectedReport.status !== 'done') {
        setError('Для заявки з підрядником спочатку потрібен статус «Виконана».')
        return
      }
      if (
        !currentEvidence ||
        currentEvidence.loading ||
        !currentEvidence.photos.some((photo) => photo.kind === 'after' && photo.src)
      ) {
        setError('Спочатку перевірте доступне фото «після» виконаних робіт.')
        return
      }
    }

    if (status === 'rejected' && !rejectReason.trim()) {
      setError('Вкажіть причину відхилення заявки.')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')
    try {
      await changeStatus(selectedReport.id, {
        status,
        comment: comment.trim() || undefined,
        reject_reason: status === 'rejected' ? rejectReason.trim() : undefined,
        // Поле дати дає рядок YYYY-MM-DD; строк має сенс лише при прийнятті чи початку робіт
        deadline:
          /^\d{4}-\d{2}-\d{2}$/.test(deadline) &&
          (status === 'accepted' || status === 'in_progress')
            ? deadline
            : undefined,
            needs_contractor: status === 'accepted' ? needsContractor : undefined,
      })
      setSelectedId(selectedReport.id)
      clearForm()
      setMessage(
        `Статус заявки №${selectedReport.number} змінено на «${statusLabels[status]}». ` +
          (status === 'accepted' && needsContractor
            ? 'Заявку передано адміністратору для призначення підрядника. '
            : '') +
          'Водій отримав сповіщення.',
      )
      setReloadKey((key) => key + 1)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // Перенаправлення (POST /reports/{id}/redirect): статус не змінюється,
  // заявка переходить у чергу іншої служби, водій бачить нову службу
  async function submitRedirect() {
    if (!selectedReport) return

    if (!redirectServiceId) {
      setError('Оберіть службу, якій передати заявку.')
      return
    }
    if (!redirectComment.trim()) {
      setError('Вкажіть коментар: чому заявку передано іншій службі.')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')
    try {
      const result = await redirectReport(selectedReport.id, {
        service_id: Number(redirectServiceId),
        comment: redirectComment.trim(),
      })
      clearForm()
      setSelectedId(null)
      setMessage(
        `Заявку №${result.number} передано службі «${result.service}». ` +
          'Вона зникла з вашої черги, водій отримав сповіщення.',
      )
      setReloadKey((key) => key + 1)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const openReports = reports.filter((report) => !['resolved', 'rejected'].includes(report.status))
  const total = openReports.length
  const newCount = openReports.filter((report) => report.status === 'new').length
  // «Виконана»: підрядник здав роботи, служба має перевірити фото й акт (UC-04, крок 5).
  const doneCount = openReports.filter((report) => report.status === 'done').length
  const activeCount = openReports.filter((report) =>
    ['accepted', 'in_progress', 'done'].includes(report.status),
  ).length
  const highCount = openReports.filter((report) =>
    ['critical', 'high'].includes(report.priority),
  ).length

  const criticalCount = openReports.filter((report) => report.priority === 'critical').length

  const nextStatuses = selectedReport?.next_statuses ?? []
  const currentEvidence =
    evidence?.reportId === selectedReportId && evidence.reloadKey === reloadKey
      ? evidence
      : null
  const afterPhotos = currentEvidence?.photos.filter((photo) => photo.kind === 'after') ?? []
  const actPhotos = currentEvidence?.photos.filter((photo) => photo.kind === 'act') ?? []
  const hasAccessibleAfterPhoto = afterPhotos.some((photo) => photo.src !== null)
  const canMarkResolved =
    !!selectedReport &&
    !!currentEvidence &&
    !currentEvidence.loading &&
    hasAccessibleAfterPhoto &&
    (!selectedReport.needs_contractor || selectedReport.status === 'done')
  // Перенаправляє лише основна служба, поки роботи не почались
  const canRedirect =
    !!selectedReport &&
    ['new', 'accepted'].includes(selectedReport.status) &&
    !selectedReport.is_copy
  const redirectTargets = services.filter((service) => service.name !== selectedReport?.service)
  const canSetDeadline = nextStatuses.includes('accepted') || nextStatuses.includes('in_progress')

  return (
    <div className="rm-service-page">
      <div className="rm-service-heading">
        <div>
          <p className="rm-service-eyebrow">RoadMap / Робочий простір</p>

          <h1>Кабінет дорожньої служби</h1>
          <p>Перегляд і опрацювання дорожніх заявок вашої служби.</p>
        </div>

        <span className="rm-service-demo">Дані з бази RoadMap</span>
      </div>

      {loading && <div className="rm-service-notice">Завантаження черги заявок…</div>}

      {loadError && (
        <div className="rm-service-notice" role="alert">
          {loadError}
        </div>
      )}

      <div className="rm-service-stats">
        <div className="rm-service-stat">
          <span>Відкриті заявки</span>
          <strong>{total}</strong>
          <small>У черзі вашої служби</small>
        </div>

        <div className="rm-service-stat">
          <span>Нові заявки</span>
          <strong>{newCount}</strong>
          <small>Очікують розгляду</small>
        </div>

        <div className="rm-service-stat">
          <span>В опрацюванні</span>
          <strong>{activeCount}</strong>
          <small>Прийняті, в роботі, виконані</small>
          {doneCount > 0 && (
            <button
              type="button"
              className="rm-service-stat-link"
              onClick={() => setStatusFilter('done')}
            >
              Очікують підтвердження: {doneCount}
            </button>
          )}
        </div>

        <div className="rm-service-stat">
          <span>Високий пріоритет</span>
          <strong>{highCount}</strong>
          <small>З них критичних: {criticalCount}</small>
        </div>
      </div>

      <section className="rm-service-card">
        <div className="rm-service-section-heading">
          <div>
            <h2>Вхідні заявки</h2>
            <p>Фільтруйте та сортуйте звернення.</p>
          </div>

          <span className="rm-service-count">
            {filteredReports.length} із {reports.length}
          </span>
        </div>

        <div className="rm-service-filters">
          <label>
            Тип проблеми
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="all">Усі категорії</option>
              {typeOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Статус
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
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
            Пріоритет
            <select
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value)}
            >
              <option value="all">Усі пріоритети</option>
              {Object.entries(priorityLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Сортування
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="priority">За пріоритетом</option>
              <option value="newest">Спочатку новіші</option>
              <option value="oldest">Спочатку старіші</option>
            </select>
          </label>

          <button
            type="button"
            className="rm-service-reset"
            onClick={() => {
              setTypeFilter('all')
              setStatusFilter('open')
              setPriorityFilter('all')
              setSortBy('priority')
            }}
          >
            Скинути
          </button>
        </div>

        <div className="rm-service-table-wrap">
          <table className="rm-service-table">
            <thead>
              <tr>
                <th>№</th>
                <th>Проблема</th>
                <th>Адреса</th>
                <th>Пріоритет</th>
                <th>Статус</th>
                <th>Створено</th>
              </tr>
            </thead>

            <tbody>
              {filteredReports.map((report) => (
                <tr
                  key={report.id}
                  className={selectedReport?.id === report.id ? 'selected' : ''}
                  onClick={() => selectReport(report.id)}
                >
                  <td>№{report.number}</td>
                  <td>
                    <button
                      type="button"
                      className="rm-service-row-link"
                      onClick={() => selectReport(report.id)}
                    >
                      {report.problem_label}
                      {report.is_copy ? ' (копія)' : ''}
                    </button>
                  </td>
                  <td>{report.address ?? 'Адресу не вказано'}</td>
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
                    <span className={`rm-service-status ` + `rm-service-status--${report.status}`}>
                      {statusLabels[report.status]}
                    </span>
                  </td>
                  <td>{formatDate(report.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {!loading && filteredReports.length === 0 && (
            <p className="rm-service-empty">За вибраними фільтрами заявок немає.</p>
          )}
        </div>
      </section>

      {message && (
        <p className="rm-service-complete" role="status">
          {message}
        </p>
      )}

      {selectedReport && (
        <div className="rm-service-details-grid">
          <section className="rm-service-card">
            <div className="rm-service-section-heading">
              <div>
                <h2>Заявка №{selectedReport.number}</h2>
                <p>
                  {selectedReport.problem_label}
                  {selectedReport.is_copy ? ' · ваша служба отримала копію' : ''}
                </p>
              </div>

              <span
                className={`rm-service-status ` + `rm-service-status--${selectedReport.status}`}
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
                <span>Пріоритет</span>
                <strong>{priorityLabels[selectedReport.priority]}</strong>
              </div>

              <div>
                <span>Автор</span>
                <strong>{selectedReport.author ?? '—'}</strong>
              </div>

              <div>
                <span>Підтверджень «Теж бачу»</span>
                <strong>{selectedReport.confirmations_count}</strong>
              </div>

              <div>
                <span>Дата створення</span>
                <strong>{formatDate(selectedReport.created_at)}</strong>
              </div>
            {!['new', 'rejected'].includes(selectedReport.status) && (
                <div>
                  <span>Спосіб усунення</span>
                  <strong>
                    {selectedReport.needs_contractor ? 'Потребує підрядника' : 'Власними силами'}
                  </strong>
                </div>
              )}
              {selectedReport.deadline && (
                <div>
                  <span>Орієнтовний строк</span>
                  <strong>{formatDate(selectedReport.deadline)}</strong>
                </div>
              )}

              {selectedReport.progress_percent != null && (
                <div>
                  <span>Прогрес підрядника</span>
                  <strong>{selectedReport.progress_percent} %</strong>
                </div>
              )}

              {selectedReport.comment && (
                <div>
                  <span>Коментар водія</span>
                  <strong>{selectedReport.comment}</strong>
                </div>
              )}
            </div>

            <section className="rm-service-evidence" aria-label="Матеріали після виконання робіт">
              <div className="rm-service-evidence-heading">
                <h3>Фото після робіт та акт</h3>
                <span>Матеріали заявки №{selectedReport.number}</span>
              </div>

              {!currentEvidence || currentEvidence.loading ? (
                <p className="rm-service-evidence-note" role="status">Завантаження матеріалів…</p>
              ) : currentEvidence.error ? (
                <p className="rm-service-evidence-note" role="alert">
                  Не вдалося завантажити матеріали: {currentEvidence.error}
                </p>
              ) : (
                <div className="rm-service-evidence-grid">
                  <div className="rm-service-evidence-group">
                    <h4>Фото «після»</h4>
                    {afterPhotos.length === 0 ? (
                      <p className="rm-service-evidence-note">Фото після робіт ще не додано.</p>
                    ) : (
                      <div className="rm-service-evidence-files">
                        {afterPhotos.map((photo, index) =>
                          photo.src ? (
                            <a
                              className="rm-service-evidence-file"
                              key={photo.id}
                              href={photo.src}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Відкрити фото в новій вкладці"
                            >
                              {photo.mimeType.startsWith('image/') ? (
                                <img src={photo.src} alt={`Фото після робіт ${index + 1}`} loading="lazy" />
                              ) : (
                                <span className="rm-service-evidence-placeholder">Файл</span>
                              )}
                              <span>Фото {index + 1} · Переглянути</span>
                            </a>
                          ) : (
                            <p className="rm-service-evidence-note" key={photo.id}>
                              Фото {index + 1} тимчасово недоступне.
                            </p>
                          ),
                        )}
                      </div>
                    )}
                  </div>

                  <div className="rm-service-evidence-group">
                    <h4>Акт виконаних робіт</h4>
                    {actPhotos.length === 0 ? (
                      <p className="rm-service-evidence-note">Акт поки не додано.</p>
                    ) : (
                      <div className="rm-service-evidence-files">
                        {actPhotos.map((photo, index) =>
                          photo.src ? (
                            <a
                              className="rm-service-evidence-file"
                              key={photo.id}
                              href={photo.src}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Відкрити акт в новій вкладці"
                            >
                              {photo.mimeType.startsWith('image/') ? (
                                <img src={photo.src} alt={`Акт виконаних робіт ${index + 1}`} loading="lazy" />
                              ) : (
                                <span className="rm-service-evidence-placeholder">
                                  {photo.mimeType === 'application/pdf' ? 'PDF' : 'Документ'}
                                </span>
                              )}
                              <span>Акт {index + 1} · Переглянути</span>
                            </a>
                          ) : (
                            <p className="rm-service-evidence-note" key={photo.id}>
                              Акт {index + 1} тимчасово недоступний.
                            </p>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {selectedReport.needs_contractor && selectedReport.status !== 'done' &&
                !['resolved', 'rejected'].includes(selectedReport.status) && (
                  <p className="rm-service-evidence-hint">
                    Для заявки з підрядником підтвердження усунення стане доступним після статусу
                    «Виконана» та появи фото «після».
                  </p>
                )}
              {nextStatuses.includes('resolved') && !canMarkResolved && (
                <p className="rm-service-evidence-hint">
                  Щоб позначити проблему як усунену, потрібне доступне фото «після» робіт.
                </p>
              )}
            </section>

            <p>
              <Link to={`/reports/${selectedReport.id}`}>
                Відкрити повну картку з фото та історією →
              </Link>
            </p>

            <h3>Опрацювання заявки</h3>

            {nextStatuses.length > 0 && !showRejectForm && !showRedirectForm && (
              <div className="rm-service-reject-form">
                <label htmlFor="service-comment">Коментар для водія (необов'язково)</label>
                <textarea
                  id="service-comment"
                  rows={2}
                  maxLength={300}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder={
                    selectedReport.status === 'done'
                      ? 'Наприклад: роботи перевірено, дякуємо за звернення'
                      : 'Наприклад: бригада виїде протягом 3 днів'
                  }
                />
               {nextStatuses.includes('accepted') && (
                  <fieldset style={{ border: 0, padding: 0, margin: '0 0 13px' }}>
                    <legend style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                      Спосіб усунення
                    </legend>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        type="radio"
                        name="service-fix-method"
                        checked={!needsContractor}
                        onChange={() => setNeedsContractor(false)}
                      />
                      Власними силами служби
                    </label>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        type="radio"
                        name="service-fix-method"
                        checked={needsContractor}
                        onChange={() => setNeedsContractor(true)}
                      />
                      Потребує підрядника (призначить адміністратор)
                    </label>
                  </fieldset>
                )}
                {canSetDeadline && (
                  <>
                    <label htmlFor="service-deadline">Орієнтовний строк (необов'язково)</label>
                    <input
                      id="service-deadline"
                      type="date"
                      value={deadline}
                      onChange={(event) => setDeadline(event.target.value)}
                    />
                  </>
                )}
              </div>
            )}

            <div className="rm-service-actions">
              {nextStatuses
                .filter((status) => status !== 'rejected' && actionLabels[status])
                .map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => submitStatus(status)}
                    className="rm-service-primary"
                    disabled={saving || (status === 'resolved' && !canMarkResolved)}
                    title={status === 'resolved' && !canMarkResolved
                      ? 'Для підтвердження усунення потрібні завершення робіт і фото «після»'
                      : undefined}
                  >
                    {status === 'resolved' && selectedReport.status === 'done'
                      ? 'Підтвердити виконання й закрити'
                      : actionLabels[status]}
                  </button>
                ))}

              {canRedirect && !showRedirectForm && !showRejectForm && (
                <button
                  type="button"
                  className="rm-service-reset"
                  onClick={() => {
                    setShowRedirectForm(true)
                    setError('')
                  }}
                >
                  Перенаправити іншій службі
                </button>
              )}

              {nextStatuses.includes('rejected') && !showRejectForm && !showRedirectForm && (
                <button
                  type="button"
                  className="rm-service-danger"
                  onClick={() => {
                    setShowRejectForm(true)
                    setError('')
                  }}
                >
                  Відхилити заявку
                </button>
              )}
            </div>

            {showRedirectForm && (
              <div
                className="rm-service-reject-form"
                style={{ borderColor: '#cce7f8', background: '#f5fbff' }}
              >
                <label htmlFor="service-redirect-target">Нова служба *</label>
                <select
                  id="service-redirect-target"
                  value={redirectServiceId}
                  onChange={(event) => setRedirectServiceId(event.target.value)}
                  style={{
                    display: 'block',
                    width: '100%',
                    maxWidth: 420,
                    minHeight: 42,
                    marginBottom: 13,
                    padding: '9px 12px',
                    border: '1px solid #c9e4f6',
                    borderRadius: 9,
                    background: '#ffffff',
                    color: '#264e6d',
                    font: 'inherit',
                    fontSize: 13,
                  }}
                >
                  <option value="">— оберіть службу —</option>
                  {redirectTargets.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}
                    </option>
                  ))}
                </select>

                <label htmlFor="service-redirect-comment">Коментар *</label>
                <textarea
                  id="service-redirect-comment"
                  rows={2}
                  maxLength={300}
                  value={redirectComment}
                  onChange={(event) => setRedirectComment(event.target.value)}
                  placeholder="Наприклад: зона іншої служби"
                />

                <div className="rm-service-actions">
                  <button
                    type="button"
                    className="rm-service-primary"
                    onClick={submitRedirect}
                    disabled={saving}
                  >
                    {saving ? 'Збереження…' : 'Підтвердити перенаправлення'}
                  </button>

                  <button type="button" className="rm-service-reset" onClick={clearForm}>
                    Скасувати
                  </button>
                </div>
              </div>
            )}

            {showRejectForm && (
              <div className="rm-service-reject-form">
                <label htmlFor="service-reject-reason">Причина відхилення *</label>

                <textarea
                  id="service-reject-reason"
                  rows={3}
                  maxLength={300}
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  placeholder="Наприклад: не підтверджено на місці"
                />

                <div className="rm-service-actions">
                  <button
                    type="button"
                    className="rm-service-danger"
                    onClick={() => submitStatus('rejected')}
                    disabled={saving}
                  >
                    Підтвердити відхилення
                  </button>

                  <button type="button" className="rm-service-reset" onClick={clearForm}>
                    Скасувати
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="rm-service-error">
                {error}
              </p>
            )}

            {selectedReport.status === 'done' && (
              <p className="rm-service-complete">
                Роботи виконані. Перевірте фото «після» та акт вище перед підтвердженням усунення.
              </p>
            )}

            {['resolved', 'rejected'].includes(selectedReport.status) && (
              <p className="rm-service-complete">Опрацювання заявки завершено.</p>
            )}
          </section>

          <section className="rm-service-card">
            <h2>Місце проблеми на карті</h2>

            <div className="rm-service-map">
              <MapContainer
                key={selectedReport.id}
                center={[selectedReport.lat, selectedReport.lng]}
                zoom={16}
                scrollWheelZoom
                style={{ height: '340px', width: '100%' }}
              >
                <TileLayer
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                <CircleMarker
                  center={[selectedReport.lat, selectedReport.lng]}
                  radius={11}
                  pathOptions={{
                    color: '#ffffff',
                    weight: 3,
                    fillColor: '#2e96d1',
                    fillOpacity: 1,
                  }}
                >
                  <Popup>
                    <strong>
                      {selectedReport.problem_label} №{selectedReport.number}
                    </strong>
                    <p>{selectedReport.address ?? 'Адресу не вказано'}</p>
                  </Popup>
                </CircleMarker>
              </MapContainer>
            </div>

            <p className="rm-service-map-caption">
              Оберіть заявку в таблиці, щоб переглянути її місце розташування.
            </p>
          </section>
        </div>
      )}
    </div>
  )
}

export default ServiceDashboardPage