<template>
  <section class="page" data-module="field-visit">
    <header class="page-head">
      <div>
        <h2>现场到访</h2>
        <p class="page-desc">
          先存现场笔记，再按定位不确定范围核对点位归属；归属核定后登记到访，并可从到访记录查到实际点位与采用的定位依据。
          同名点位一律按点位编号区分。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="reload-field" @click="refreshAll">刷新</button>
        <button class="btn ghost" type="button" data-testid="reset-demo" @click="resetDemo">恢复示例场景</button>
      </div>
    </header>

    <output v-if="message" class="notice" data-testid="field-message">{{ message }}</output>
    <output v-if="errorMessage" class="notice error" data-testid="field-error">{{ errorMessage }}</output>

    <div class="field-grid">
      <article class="panel">
        <h3>① 现场笔记（本机草稿）</h3>
        <p class="panel-desc">定位回调迟到也没关系：手工原笔记先存本机草稿，之后仍能按操作编号查到。</p>
        <label class="field-label">
          <span>记录地点</span>
          <input v-model="noteForm.记录地点" data-testid="note-place" placeholder="例如：北坡" />
        </label>
        <label class="field-label">
          <span>观察主题</span>
          <input v-model="noteForm.观察主题" data-testid="note-topic" placeholder="例如：北坡观察" />
        </label>
        <label class="field-label">
          <span>记录人员</span>
          <input v-model="noteForm.记录人员" data-testid="note-person" placeholder="例如：林队员" />
        </label>
        <label class="field-label">
          <span>笔记内容</span>
          <textarea v-model="noteForm.笔记内容" data-testid="note-body" rows="3" placeholder="手工原笔记"></textarea>
        </label>
        <div class="controls">
          <button class="btn primary" type="button" data-testid="save-note" @click="saveNote">保存为本机草稿</button>
          <small v-if="operationCode" data-testid="operation-code">当前操作 {{ operationCode }}</small>
        </div>
      </article>

      <article class="panel">
        <h3>② 定位读数与归属核对</h3>
        <p class="panel-desc">
          只有定位误差圆完全落在某一点位的业务范围内，才自动核定；多处相交或只是部分相交，必须人工核对。
        </p>
        <label class="field-label">
          <span>经纬坐标</span>
          <input v-model="locationForm.经纬坐标" data-testid="location-coords" placeholder="例如：30.123600, 120.456789" />
        </label>
        <label class="field-label">
          <span>定位精度（米）</span>
          <input v-model="locationForm.定位精度" data-testid="location-accuracy" placeholder="例如：24" />
        </label>
        <label class="field-label">
          <span>定位时刻</span>
          <input v-model="locationForm.定位时刻" data-testid="location-time" placeholder="留空取当前时间" />
        </label>
        <div class="controls">
          <button class="btn secondary" type="button" data-testid="capture-location" @click="captureLocation">
            读取手机定位（含精度）
          </button>
          <button class="btn primary" type="button" data-testid="save-location" @click="saveLocation">
            登记定位记录并核对归属
          </button>
          <small v-if="operationCode">挂到操作 {{ operationCode }}，并关联笔记</small>
        </div>
      </article>
    </div>

    <article class="panel wide">
      <h3>归属核对结论</h3>
      <p v-if="coverage.note" class="panel-desc">当前操作已经保存笔记：{{ coverage.note }}</p>
      <div v-if="!coverage.row" class="empty-state" data-testid="coverage-empty">
        还没有这一步的定位记录。可以先在上面登记读数，或从下面的定位记录列表重新打开一笔操作。
      </div>
      <div v-else data-testid="coverage-panel" :data-state="coverage.state">
        <div class="coverage-head">
          <strong data-testid="coverage-state">{{ coverage.state }}</strong>
          <span v-if="coverage.locationCode" class="tag">定位记录 {{ coverage.locationCode }}</span>
          <span v-if="coverage.visitCode" class="tag ok">到访回执 {{ coverage.visitCode }}</span>
        </div>
        <p data-testid="coverage-basis">定位依据：{{ coverage.basis }}</p>
        <p data-testid="coverage-reason">核对说明：{{ coverage.reason }}</p>
        <ul v-if="coverage.candidates.length" class="candidate-list">
          <li v-for="item in coverage.candidates" :key="item.code" :data-testid="`candidate-${item.code}`">
            {{ item.name }}（{{ item.code }}）：中心距 {{ item.distance }} 米，{{ item.containment }}，
            圆心距 {{ item.center }}，业务半径 {{ item.radius }} 米
          </li>
        </ul>
        <ul v-else class="candidate-list">
          <li data-testid="candidate-none">没有任何已确认点位的业务范围与这次读数相交</li>
        </ul>

        <div class="controls" v-if="coverage.row">
          <button class="btn" type="button" data-testid="recheck-ownership" @click="recheck">重新核对归属</button>
          <button class="btn" type="button" data-testid="reopen-operation" @click="reopen">重新打开这笔操作</button>
        </div>

        <div class="sub-block" v-if="coverage.state !== '已核定点位' && coverage.state !== '人工核定到点位'">
          <h4>更正为有效点位读数</h4>
          <p class="panel-desc">更正后重新按不确定范围核定；原读数会留在核对说明里。与读数完全不相交的点位不能用来确认。</p>
          <div class="inline-fields">
            <label class="field-label"><span>经纬坐标</span><input v-model="correctForm.经纬坐标" data-testid="correct-coords" /></label>
            <label class="field-label"><span>定位精度（米）</span><input v-model="correctForm.定位精度" data-testid="correct-accuracy" /></label>
          </div>
          <button class="btn" type="button" data-testid="correct-location" @click="correct">更正读数并重新核定</button>
        </div>

        <div class="sub-block" v-if="coverage.state === '待人工核对'">
          <h4>人工核对归属</h4>
          <p class="panel-desc">只能从与本次读数相交的点位里选；必须写明现场核对依据，不能仅凭距离更近。</p>
          <div class="inline-fields">
            <label class="field-label">
              <span>候选点位</span>
              <select v-model="confirmForm.siteCode" data-testid="confirm-site-code">
                <option value="">请选择候选点位</option>
                <option v-for="item in coverage.candidates" :key="item.code" :value="item.code">
                  {{ item.name }}（{{ item.code }}）
                </option>
              </select>
            </label>
            <label class="field-label">
              <span>核对依据</span>
              <input v-model="confirmForm.reason" data-testid="confirm-reason" placeholder="例如：现场笔记记载坡面朝北" />
            </label>
          </div>
          <button class="btn" type="button" data-testid="confirm-ownership" @click="confirmOwnership">核定到所选点位</button>
        </div>

        <div class="sub-block">
          <h4>登记到访</h4>
          <div class="inline-fields">
            <label class="field-label">
              <span>观察人员</span>
              <input v-model="visitForm.观察人员" data-testid="visit-observer" placeholder="例如：林队员" />
            </label>
            <label class="field-label">
              <span>到访时刻</span>
              <input v-model="visitForm.到访时刻" data-testid="visit-time" placeholder="留空取当前时间" />
            </label>
            <label class="field-label">
              <span>关联路线</span>
              <select v-model="visitForm.关联路线" data-testid="visit-route" :disabled="!ownershipReady">
                <option value="">不关联路线</option>
                <option v-for="item in routeOptions" :key="item.code" :value="item.code">
                  {{ item.code }}：{{ item.start }} → {{ item.end }}
                </option>
              </select>
            </label>
          </div>
          <p v-if="!ownershipReady" class="panel-desc" data-testid="route-disabled-hint">
            归属未核定时「关联路线」这一项不能选；核定后路线起点会写入实际点位及其编号。
          </p>
          <button class="btn primary" type="button" data-testid="register-visit" :disabled="!ownershipReady" @click="registerVisitNow">
            登记到访
          </button>
        </div>
      </div>
    </article>

    <article class="panel wide">
      <h3>定位记录（可重新打开）</h3>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>登记编号</th><th>操作编号</th><th>定位时刻</th><th>经纬坐标</th><th>定位精度</th>
            <th>归属状态</th><th>归属点位</th><th>关联到访</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in locations" :key="row.id" :data-testid="`location-row-${row.id}`">
            <td>{{ row['登记编号'] }}</td>
            <td>{{ row['操作编号'] }}</td>
            <td>{{ row['定位时刻'] }}</td>
            <td>{{ row['经纬坐标'] }}</td>
            <td>±{{ row['定位精度'] }} 米</td>
            <td>{{ row['归属状态'] }}</td>
            <td>
              {{ row['归属点位'] || '—' }}
              <small v-if="row['归属点位编号']">（{{ row['归属点位编号'] }}）</small>
            </td>
            <td>{{ row['关联到访'] || '—' }}</td>
            <td>
              <button class="link" type="button" :data-testid="`open-location-${row.id}`" @click="selectLocation(Number(row.id))">
                打开这笔操作
              </button>
            </td>
          </tr>
          <tr v-if="!locations.length"><td colspan="9" class="empty-state">还没有定位记录</td></tr>
        </tbody>
      </table></div>
    </article>

    <article class="panel wide">
      <h3>操作去向查询</h3>
      <p class="panel-desc">用操作编号、笔记编号、定位登记编号或到访回执号，都能找到同一笔操作的笔记、定位和到访去向。</p>
      <div class="controls">
        <input v-model="trailQuery" data-testid="trail-query" placeholder="例如 OP-0101 / NOTE-0101 / LOCA-0101 / VISI-0101" />
        <button class="btn" type="button" data-testid="trail-search" @click="searchTrail">查找</button>
      </div>
      <div v-if="trail" data-testid="trail-result">
        <h4>操作 {{ trail.operationCode }} 去向</h4>
        <p><strong>笔记：</strong>
          <span v-for="(note, index) in trail.notes" :key="note.id">
            <span v-if="index">；</span>
            {{ note['登记编号'] }}（{{ note['记录地点'] }}）本机草稿={{ note['本机草稿'] }}，关联到访={{ note['关联到访'] || '—' }}
          </span>
          <span v-if="!trail.notes.length">无</span>
        </p>
        <p><strong>定位：</strong>
          <span v-for="(location, index) in trail.locations" :key="location.id">
            <span v-if="index">；</span>
            {{ location['登记编号'] }} {{ location['归属状态'] }} {{ location['归属点位'] || '未核定' }}
            <span v-if="location['归属点位编号']">（{{ location['归属点位编号'] }}）</span>
          </span>
          <span v-if="!trail.locations.length">无</span>
        </p>
        <p><strong>到访：</strong>
          <span v-for="(visit, index) in trail.visits" :key="visit.id">
            <span v-if="index">；</span>
            {{ visit['登记编号'] }} {{ visit['实际点位'] }}（{{ visit['点位编号'] }}）{{ visit.status }}
          </span>
          <span v-if="!trail.visits.length">未登记</span>
        </p>
      </div>
      <p v-else-if="trailQuery && trailMissing" class="panel-desc" data-testid="trail-missing">没有找到这笔操作</p>
    </article>

    <article class="panel wide">
      <h3>路线页 · 核对这趟的出发记录</h3>
      <p class="panel-desc">
        先核对这条路线是否已有可领的出发记录；已经发出的要指明实际集合点。若仍在等待，北坡核对完成后可从同一次安排继续出发。
      </p>
      <div class="controls">
        <select v-model="routeCheckCode" data-testid="route-check-select">
          <option value="">选择步行路线</option>
          <option v-for="item in routeOptions" :key="item.code" :value="item.code">
            {{ item.code }}：{{ item.start }} → {{ item.end }}
          </option>
        </select>
        <button class="btn" type="button" data-testid="check-route-departures" @click="checkRoute">核对出发记录</button>
      </div>
      <div v-if="routeCheck" data-testid="route-check-result" :data-state="routeCheck.state">
        <p><strong>{{ routeCheck.message }}</strong></p>
        <div class="table-scroll"><table class="data-table">
          <thead>
            <tr><th>出发安排</th><th>关联路线</th><th>出发状态</th><th>实际集合点</th><th>满足依据</th><th>冲突说明</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in routeCheck.rows" :key="row.id" :data-testid="`departure-row-${row.id}`">
              <td>{{ row['登记编号'] }}</td>
              <td>{{ row['关联路线'] }}</td>
              <td>{{ row['出发状态'] }}</td>
              <td>{{ row['集合点'] }}（{{ row['集合点编号'] }}）</td>
              <td>{{ row['满足依据'] || '—' }}</td>
              <td>{{ row['冲突说明'] || '—' }}</td>
              <td class="row-actions">
                <button class="link" type="button" :data-testid="`recheck-departure-${row.id}`" @click="recheckDepartureNow(Number(row.id))">核对</button>
                <button
                  class="link"
                  type="button"
                  :data-testid="`issue-departure-${row.id}`"
                  :disabled="String(row['出发状态']) !== '可领取'"
                  @click="issueDepartureNow(Number(row.id))"
                >领取出发</button>
              </td>
            </tr>
            <tr v-if="!routeCheck.rows.length"><td colspan="7" class="empty-state">这趟还没有出发安排</td></tr>
          </tbody>
        </table></div>
        <div class="sub-block">
          <h4>后补依据不会改写已发出的集合点</h4>
          <p class="panel-desc">发出后再补北坡的到访，只会补足「满足依据」；实际集合点保持发放时的点位。</p>
        </div>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'

import {
  checkOwnership,
  confirmOwnership as confirmOwnershipAction,
  checkRouteDepartures,
  correctLocation,
  coverageOfLocation,
  createLocation,
  issueDeparture,
  lookupTrail,
  recheckDeparture,
  registerVisit,
  reopenOperation as reopenOperationAction,
  saveNoteDraft,
  type FieldResult,
} from '@/api/field-ops-service'
import { listEntries, resetModule } from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { activeOperation, setActiveOperation } from '@/domain/operation'

const message = ref('')
const errorMessage = ref('')
const operationCode = ref(activeOperation())
const selectedLocationId = ref<number | null>(null)
const locations = ref<EntryRow[]>([])
const siteRows = ref<EntryRow[]>([])
const routeRows = ref<EntryRow[]>([])
const trailQuery = ref('')
const trailMissing = ref(false)
const trail = ref<ReturnType<typeof lookupTrail>>(null)
const routeCheckCode = ref('')
const routeCheck = ref<{ state: string; message: string; rows: EntryRow[] } | null>(null)

const noteForm = reactive({ 记录地点: '', 观察主题: '', 记录人员: '', 笔记内容: '' })
const locationForm = reactive({ 经纬坐标: '', 定位精度: '', 定位时刻: '' })
const correctForm = reactive({ 经纬坐标: '', 定位精度: '' })
const confirmForm = reactive({ siteCode: '', reason: '' })
const visitForm = reactive({ 观察人员: '', 到访时刻: '', 关联路线: '' })

function report(result: FieldResult): boolean {
  errorMessage.value = ''
  if (!result.ok) {
    errorMessage.value = result.message
    message.value = ''
    return false
  }
  message.value = result.message
  return true
}

function refreshLists() {
  locations.value = listEntries('location').items
  siteRows.value = listEntries('site').items
  routeRows.value = listEntries('route').items
}

const coverage = computed(() => {
  const id = selectedLocationId.value
  const row = id === null ? null : locations.value.find((item) => Number(item.id) === id) || null
  if (!row) {
    return {
      row: null,
      state: '',
      locationCode: '',
      visitCode: '',
      basis: '',
      reason: '',
      candidates: [] as { code: string; name: string; distance: number; containment: string; center: string; radius: string }[],
      note: '',
    }
  }
  const parsed = coverageOfLocation(Number(row.id)).coverage
  const candidates = parsed
    ? parsed.candidates
        .map((item) => ({
          code: item.site.code,
          name: item.site.name,
          distance: Math.round(item.distance),
          containment: item.containment,
          center: `${item.site.lat}, ${item.site.lon}`,
          radius: String(item.site.radius),
        }))
        .sort((a, b) => a.distance - b.distance)
    : []
  const note = String(row['关联笔记'] ?? '')
  const noteRow = note ? listEntries('note').items.find((item) => String(item['登记编号']) === note) : null
  return {
    row,
    state: String(row['归属状态'] ?? ''),
    locationCode: String(row['登记编号'] ?? ''),
    visitCode: String(row['关联到访'] ?? ''),
    basis: String(row['定位依据'] ?? ''),
    reason: String(row['核对说明'] ?? ''),
    candidates,
    note: noteRow ? `${noteRow['登记编号']}（${noteRow['记录地点']}）：${noteRow['笔记内容']}` : '',
  }
})

const ownershipReady = computed(
  () => coverage.value.state === '已核定点位' || coverage.value.state === '人工核定到点位',
)

const routeOptions = computed(() =>
  routeRows.value.map((row) => ({
    code: String(row['登记编号'] ?? ''),
    start: String(row['起始点位'] ?? ''),
    end: String(row['终止点位'] ?? ''),
  })),
)

watch(operationCode, (value) => setActiveOperation(value))

function saveNote() {
  const result = saveNoteDraft({
    记录地点: noteForm.记录地点,
    观察主题: noteForm.观察主题,
    记录人员: noteForm.记录人员,
    笔记内容: noteForm.笔记内容,
    关联操作编号: operationCode.value,
  })
  if (report(result)) {
    operationCode.value = result.operationCode || ''
    trailQuery.value = result.operationCode || ''
    refreshLists()
    searchTrail()
  }
}

function hasNoteContent(): boolean {
  return Boolean(noteForm.记录地点.trim() && noteForm.观察主题.trim() && noteForm.记录人员.trim() && noteForm.笔记内容.trim())
}

function captureLocation() {
  if (!navigator.geolocation) {
    errorMessage.value = '此设备无法定位，可以手工填写经纬坐标与定位精度'
    return
  }
  errorMessage.value = ''
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locationForm.经纬坐标 = `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`
      locationForm.定位精度 = String(Math.round(position.coords.accuracy))
      message.value = `已读取手机定位，精度 ±${Math.round(position.coords.accuracy)} 米；确认无误后登记`
    },
    (error) => {
      errorMessage.value = `定位失败：${error.message}；可以手工填写经纬坐标与定位精度`
    },
    { timeout: 10000, enableHighAccuracy: true },
  )
}

function saveLocation() {
  // 定位回调前先落草稿：手上有笔记就先把原笔记存住，迟到的是定位不是笔记。
  if (!operationCode.value && hasNoteContent()) {
    const noteResult = saveNoteDraft({
      记录地点: noteForm.记录地点,
      观察主题: noteForm.观察主题,
      记录人员: noteForm.记录人员,
      笔记内容: noteForm.笔记内容,
      关联操作编号: '',
    })
    if (noteResult.ok) operationCode.value = noteResult.operationCode || ''
  }
  const result = createLocation({
    定位时刻: locationForm.定位时刻,
    经纬坐标: locationForm.经纬坐标,
    定位精度: locationForm.定位精度,
    操作编号: operationCode.value,
  })
  if (report(result)) {
    operationCode.value = result.operationCode || operationCode.value
    refreshLists()
    if (result.code) selectByCode(result.code)
  }
}

function selectByCode(code: string) {
  const row = listEntries('location').items.find((item) => String(item['登记编号']) === code)
  if (row) selectLocation(Number(row.id))
}

function selectLocation(id: number) {
  selectedLocationId.value = id
  const row = locations.value.find((item) => Number(item.id) === id)
  if (row) {
    operationCode.value = String(row['操作编号'] ?? '')
    correctForm.经纬坐标 = String(row['经纬坐标'] ?? '')
    correctForm.定位精度 = String(row['定位精度'] ?? '')
    confirmForm.siteCode = ''
    confirmForm.reason = ''
    trailQuery.value = String(row['操作编号'] ?? '')
  }
  errorMessage.value = ''
}

function recheck() {
  if (selectedLocationId.value === null) return
  report(checkOwnership(selectedLocationId.value))
  refreshLists()
}

function reopen() {
  if (selectedLocationId.value === null) return
  const result = reopenOperationAction(selectedLocationId.value)
  report(result)
  refreshLists()
}

function correct() {
  if (selectedLocationId.value === null) return
  const result = correctLocation(selectedLocationId.value, {
    经纬坐标: correctForm.经纬坐标,
    定位精度: correctForm.定位精度,
  })
  report(result)
  refreshLists()
}

function confirmOwnership() {
  if (selectedLocationId.value === null) {
    report({ ok: false, message: '请先打开一条定位记录' })
    return
  }
  const result = confirmOwnershipAction(selectedLocationId.value, confirmForm.siteCode, confirmForm.reason)
  report(result)
  refreshLists()
}

function registerVisitNow() {
  if (selectedLocationId.value === null) return
  const result = registerVisit(selectedLocationId.value, {
    观察人员: visitForm.观察人员,
    到访时刻: visitForm.到访时刻,
    关联路线: visitForm.关联路线,
  })
  report(result)
  refreshLists()
  const route = visitForm.关联路线
  if (route) {
    routeCheckCode.value = route
    checkRoute()
  }
}

function searchTrail() {
  const found = lookupTrail(trailQuery.value)
  trail.value = found
  trailMissing.value = found === null && trailQuery.value.trim() !== ''
}

function checkRoute() {
  const result = checkRouteDepartures(routeCheckCode.value)
  if (!result.ok) {
    report(result)
    routeCheck.value = null
    return
  }
  routeCheck.value = {
    state: result.state ?? '',
    message: result.message,
    rows: result.items ?? [],
  }
  errorMessage.value = ''
  refreshLists()
}

function recheckDepartureNow(id: number) {
  const result = recheckDeparture(id)
  report(result)
  refreshLists()
  checkRoute()
}

function issueDepartureNow(id: number) {
  const result = issueDeparture(id, {})
  report(result)
  refreshLists()
  checkRoute()
}

function resetDemo() {
  for (const key of ['site', 'route', 'departure', 'visit', 'note', 'location']) resetModule(key)
  operationCode.value = ''
  setActiveOperation('')
  selectedLocationId.value = null
  message.value = '已恢复示例场景'
  errorMessage.value = ''
  routeCheck.value = null
  refreshLists()
  const pending = locations.value.find((row) => String(row['归属状态']) === '待人工核对')
  if (pending) selectLocation(Number(pending.id))
  const preferred = routeRows.value.find((row) => String(row['登记编号']) === 'ROUT-0102')
  if (preferred) {
    routeCheckCode.value = String(preferred['登记编号'])
    checkRoute()
  }
}

function refreshAll() {
  refreshLists()
  if (selectedLocationId.value !== null) selectLocation(selectedLocationId.value)
  if (routeCheckCode.value) checkRoute()
}

onMounted(() => {
  refreshLists()
  if (!operationCode.value) {
    const pending = locations.value.find((row) => String(row['归属状态']) === '待人工核对')
    if (pending) selectLocation(Number(pending.id))
  } else {
    selectByCode(operationCode.value)
  }
  // 默认展示东段路线，便于直接核对已有可领/已发出的出发记录。
  const preferred = routeRows.value.find((row) => String(row['登记编号']) === 'ROUT-0102')
  if (preferred) {
    routeCheckCode.value = String(preferred['登记编号'])
    checkRoute()
  }
})
</script>
