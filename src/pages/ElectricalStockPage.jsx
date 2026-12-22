import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  getStockItems, createStockItem, updateStockItem, deleteStockItem,
  getStockTransactions, createStockTransaction, updateStockTransaction, deleteStockTransaction,
  loginAdmin, verifyAdmin, logoutAdmin,
  getSettings, updateSetting,
} from '../services/api'
import ThaiDateInput from '../components/ThaiDateInput'
import * as XLSX from 'xlsx'

const EMPTY_ITEM = { code: '', name: '', unit: '', unitPrice: '', balance: '', category: '' }
const EMPTY_TXN  = { itemId: '', type: 'จ่าย', qty: '', party: '', docNo: '', date: '', note: '', unitPrice: '' }
const EMPTY_ENTRY_ROW = { itemId: '', qty: '', unitPrice: '', note: '' }

// Independently-tracked material categories sharing the same dashboard/registry/history/
// summary tabs — the active one filters which items and transactions show everywhere.
// `dept` is the owning division printed on the รายงานวัสดุคงเหลือ header.
const CATEGORIES = [
  { key: 'วัสดุไฟฟ้า',   icon: '⚡', label: 'ไฟฟ้า', dept: 'กองช่าง' },
  { key: 'วัสดุก่อสร้าง', icon: '🏗️', label: 'กองช่าง', dept: 'กองช่าง' },
  { key: 'วัสดุสำนักงาน', icon: '🗄️', label: 'วัสดุสำนักงาน', dept: 'กองช่าง' },
  { key: 'วัสดุสำนักปลัด', icon: '📁', label: 'สำนักปลัด', dept: 'กองช่าง' },
  { key: 'วัสดุสำนักงาน (กองคลัง)', icon: '📎', label: 'วัสดุสำนักงาน (กองคลัง)', dept: 'กองคลัง' },
  { key: 'วัสดุคอมพิวเตอร์ (กองคลัง)', icon: '💻', label: 'วัสดุคอมพิวเตอร์ (กองคลัง)', dept: 'กองคลัง' },
  { key: 'วัสดุสำนักงาน (กองสาธารณสุข)', icon: '🏥', label: 'วัสดุสำนักงาน (กองสาธารณสุข)', dept: 'กองสาธารณสุข' },
]
const DEFAULT_CATEGORY = CATEGORIES[0].key
function categoryOf(item) { return item?.category || DEFAULT_CATEGORY }
function deptOf(category) { return CATEGORIES.find(c => c.key === category)?.dept || 'กองช่าง' }

// Default signers shown on the printed "รายงานวัสดุคงเหลือ" report — editable by admins,
// saved server-side per category (staff in these positions differ per category, and
// change over time regardless).
const REPORT_SIGNERS_SETTING_PREFIX = 'stockReportSigners_'
function signersSettingKey(category) { return REPORT_SIGNERS_SETTING_PREFIX + category }
const DEFAULT_REPORT_SIGNERS_BY_CATEGORY = {
  'วัสดุไฟฟ้า': [
    { name: 'นายจิตรกร  แปงมูล', position: 'นายช่างไฟฟ้าชำนาญงาน' },
    { name: 'นายประวิทย์  อาจหาญ', position: 'ผู้อำนวยการกองช่าง' },
  ],
  'วัสดุก่อสร้าง': [
    { name: 'นายปกรณ์  อินปั๋น', position: 'ผู้ช่วยนายช่างโยธา' },
    { name: 'นายประวิทย์  อาจหาญ', position: 'ผู้อำนวยการกองช่าง' },
  ],
  // Signer 1 left blank — no name given yet, fill in via ✏️ แก้ไขชื่อผู้ลงนาม.
  'วัสดุสำนักงาน': [
    { name: '', position: '' },
    { name: 'นายประวิทย์  อาจหาญ', position: 'ผู้อำนวยการกองช่าง' },
  ],
  // Both signers left blank — สำนักปลัด has its own staff, not กองช่าง's; fill in via
  // ✏️ แก้ไขชื่อผู้ลงนาม once the names are known.
  'วัสดุสำนักปลัด': [
    { name: '', position: '' },
    { name: '', position: '' },
  ],
  // กองคลัง's own staff — names not given yet, fill in via ✏️ แก้ไขชื่อผู้ลงนาม.
  'วัสดุสำนักงาน (กองคลัง)': [
    { name: '', position: '' },
    { name: '', position: '' },
  ],
  'วัสดุคอมพิวเตอร์ (กองคลัง)': [
    { name: '', position: '' },
    { name: '', position: '' },
  ],
  // กองสาธารณสุข's own staff — names not given yet, fill in via ✏️ แก้ไขชื่อผู้ลงนาม.
  'วัสดุสำนักงาน (กองสาธารณสุข)': [
    { name: '', position: '' },
    { name: '', position: '' },
  ],
}

function money2(n) {
  return (n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function thaiDateShort(dateInput) {
  const d = new Date(dateInput)
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear() + 543}`
}

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']

// Official-letter style for แบบคำร้องงานไฟฟ้า: "31 เดือน ตุลาคม พ.ศ. 2569" (follows "วันที่ ")
function thaiDateLong(dateInput) {
  const d = new Date(dateInput)
  return `${d.getDate()} เดือน ${THAI_MONTHS[d.getMonth()]} พ.ศ. ${d.getFullYear() + 543}`
}

const NAV = [
  { key: 'dashboard', icon: '🏠', label: 'แดชบอร์ด' },
  { key: 'entry',     icon: '✍️', label: 'บันทึกรับ-จ่าย' },
  { key: 'registry',  icon: '📋', label: 'ทะเบียนวัสดุ' },
  { key: 'history',   icon: '🧾', label: 'ประวัติรับ-จ่าย' },
  { key: 'summary',   icon: '📈', label: 'รายงานประจำปี' },
]

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

// Wraps admin-typed text in blue on the live on-screen preview so it's easy to tell "what I
// just typed" from the form's static boilerplate — print stays plain black/white, so callers
// only ever pass highlight=true for the on-screen preview, never for the print-only version.
function Filled({ text, fallback = '.....', highlight }) {
  if (!text) return fallback
  return highlight ? <span className="text-blue-600 font-semibold">{text}</span> : text
}

// Shared markup for แบบคำร้องงานไฟฟ้า — used both for the live on-screen draft preview
// (fed with the entry form's current, unsaved values, highlight=true) and the print-only slip
// (fed with the last submitted batch, highlight=false/omitted), so the two never drift apart.
// The paper form repeats this same three-line checkbox block twice (once under "เรื่อง",
// once under "ข้าพเจ้ามีความประสงค์") — kept as one piece so both copies stay identical.
function SubjectCheckboxes({ request, leadIn, highlight }) {
  const box = v => {
    const checked = request.subject === v
    const mark = checked ? '☑' : '☐'
    return checked && highlight ? <span className="text-blue-600 font-semibold">{mark}</span> : mark
  }
  // The lead-in ("เรื่อง") sits in its own fixed-width column so every checkbox line starts
  // at the same indent — all four ☐ marks line up in one column, in both copies of the block.
  return (
    <div className="flex">
      <span className="w-10 flex-shrink-0">{leadIn}</span>
      <div className="flex-1 pl-4 space-y-0.5">
        <div className="grid grid-cols-2 gap-x-2">
          <p>{box('ซ่อมไฟฟ้าสาธารณะ')} แจ้งซ่อมไฟฟ้าสาธารณะ</p>
          <p>{box('เพิ่มจุดติดตั้งไฟฟ้าสาธารณะ')} ขอเพิ่มจุดติดตั้งไฟฟ้าสาธารณะ</p>
        </div>
        <p>
          {box('ซ่อมระบบไฟฟ้าประปาหมู่บ้าน')} แจ้งซ่อมระบบไฟฟ้าของประปาหมู่บ้าน หมู่ที่ {request.subject === 'ซ่อมระบบไฟฟ้าประปาหมู่บ้าน' ? <Filled text={request.subjectMoo} highlight={highlight} /> : '.....'} ตำบลแม่ใส
        </p>
        <p>{box('อื่นๆ')} อื่นๆ {request.subject === 'อื่นๆ' ? <Filled text={request.subjectOther} fallback="" highlight={highlight} /> : ''}</p>
      </div>
    </div>
  )
}

function ElectricalRequestDoc({ request, dateLabel, rows, signers, highlight = false }) {
  return (
    <>
      <p>ที่พิเศษ/ <Filled text={request.docNo} highlight={highlight} /></p>
      <h1 className="text-center text-base font-bold my-1">แบบคำร้องงานไฟฟ้า</h1>
      <p className="text-right">เขียนที่ กองช่าง องค์การบริหารส่วนตำบลแม่ใส</p>
      {/* Starts at the page's horizontal centre — directly under the middle of the centred title */}
      <p className="pl-[50%] mb-2">วันที่ <Filled text={dateLabel} highlight={highlight} /></p>

      {/* The body lines below start at the checkbox column: SubjectCheckboxes' w-10 lead-in
          column + pl-4 = 3.5rem, so นายก, ข้าพเจ้า, หมายเลขโทรศัพท์, เนื่องจาก and จุดที่ ๑–๓ all line
          up with the ☐ marks (first-line indent only — wrapped text returns to the margin) */}
      <p className="flex"><span className="w-14 flex-shrink-0">เรียน</span>นายกองค์การบริหารส่วนตำบลแม่ใส</p>
      <p className="mb-1 indent-14">
        ข้าพเจ้า <Filled text={request.requesterName} highlight={highlight} /> บ้านเลขที่ <Filled text={request.requesterHouseNo} highlight={highlight} /> หมู่ที่ <Filled text={request.requesterMoo} highlight={highlight} /> ตำบล<Filled text={request.requesterTambon} highlight={highlight} /> อำเภอ<Filled text={request.requesterAmphoe} highlight={highlight} /> จังหวัด<Filled text={request.requesterProvince} highlight={highlight} />
      </p>
      <p className="mb-1 indent-14">หมายเลขโทรศัพท์ <Filled text={request.requesterPhone} highlight={highlight} /> &nbsp;&nbsp;&nbsp;ข้าพเจ้ามีความประสงค์</p>
      <div className="mb-2 space-y-0.5">
        <SubjectCheckboxes request={request} highlight={highlight} />
      </div>

      <p className="mb-1 indent-14">เนื่องจาก <Filled text={request.reason} highlight={highlight} /> ดังนี้</p>
      <p className="indent-14">จุดที่ ๑ <Filled text={request.point1} highlight={highlight} /></p>
      <p className="indent-14">จุดที่ ๒ <Filled text={request.point2} highlight={highlight} /></p>
      <p className="mb-3 indent-14">จุดที่ ๓ <Filled text={request.point3} highlight={highlight} /></p>

      <div className="flex justify-around mt-8 text-center">
        <div>
          <p>ลงชื่อ ....................................................... ผู้ยื่นคำร้อง</p>
          <p className="mt-1">( <Filled text={request.requesterName} fallback="......................................................." highlight={highlight} /> )</p>
        </div>
        <div>
          <p>ลงชื่อ ....................................................... ผู้เสนอ</p>
          <p className="mt-1">( {signers[0].name} )</p>
          <p>{signers[0].position}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 mt-8 border-t border-black pt-2">
        <div>
          <p className="font-semibold mb-6">ความเห็นผู้อำนวยการกองช่าง</p>
          <p>ลงชื่อ .......................................</p>
          <p className="mt-1">( {signers[1].name || '..........................................'} )</p>
          <p>{signers[1].position || 'ผู้อำนวยการกองช่าง'}</p>
        </div>
        <div>
          <p className="font-semibold mb-6">ความเห็นปลัดฯ</p>
          <p>ลงชื่อ .......................................</p>
          <p className="mt-1">( .......................................... )</p>
          <p>ปลัดองค์การบริหารส่วนตำบลแม่ใส</p>
        </div>
        <div>
          <p className="font-semibold">ความเห็นนายกฯ</p>
          <p>☐ อนุมัติ&nbsp;&nbsp;&nbsp;☐ ไม่อนุมัติ</p>
          <p className="mt-4">ลงชื่อ .......................................</p>
          <p className="mt-1">( .......................................... )</p>
          <p>นายกองค์การบริหารส่วนตำบลแม่ใส</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4 items-start">
        <div>
          <p className="font-semibold mb-1">วัสดุอุปกรณ์ที่นำไปใช้ มีดังนี้</p>
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr>
                <th className="border border-black p-1 w-8">ลำดับ</th>
                <th className="border border-black p-1">รายการ</th>
                <th className="border border-black p-1 w-12">จำนวน</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td className="border border-black p-1 text-center text-gray-400" colSpan={3}>— ยังไม่มีรายการวัสดุ —</td></tr>
              )}
              {rows.map((t, idx) => (
                <tr key={t._id ?? idx}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className={`border border-black p-1 ${highlight ? 'text-blue-600 font-semibold' : ''}`}>{t.itemName}</td>
                  <td className={`border border-black p-1 text-center ${highlight ? 'text-blue-600 font-semibold' : ''}`}>{t.qty.toLocaleString()} {t.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="border border-black p-2 space-y-1">
          <p>☐ ได้ดำเนินการแล้ว เมื่อวันที่ ......./......./.......</p>
          <p>☐ ตรวจสอบแล้วใช้งานได้</p>
          <p>☐ แจ้งการซ่อม/ติดตั้งให้ผู้แจ้งทราบเรียบร้อยแล้ว</p>
          <div className="text-center pt-3">
            <p>(ลงชื่อ) .......................................</p>
            <p className="mt-1">ผู้ยื่นคำร้อง</p>
            <p className="mt-1">วันที่ ......./......./.......</p>
          </div>
        </div>
      </div>
    </>
  )
}

// Thai fiscal year (Buddhist): Oct 1 - Sep 30. Oct-Dec belongs to the *next* fiscal year.
function fiscalYearOf(dateInput) {
  const d = new Date(dateInput)
  const buddhist = d.getFullYear() + 543
  return d.getMonth() >= 9 ? buddhist + 1 : buddhist
}
function fiscalYearEnd(fy) {
  return new Date(fy - 543, 8, 30, 23, 59, 59, 999) // Sep 30, end of day
}

// For a given item, reconstruct opening balance / received / withdrawn / closing balance
// for a fiscal year, purely from that item's transaction history (sorted by date).
function computeItemYear(item, itemTxns, fy) {
  const prevEnd = fiscalYearEnd(fy - 1)
  const yearEnd = fiscalYearEnd(fy)
  // date-only tiebreaker is missing elsewhere: with several same-day transactions (e.g. a
  // batch of จ่าย entries all dated the same day), comparing only by date leaves their
  // relative order unstable — picking the wrong one as "last of the year" and reading its
  // balanceAfter as next year's opening balance. createdAt as a tiebreaker fixes that, same
  // as every other transaction sort in this file.
  const sorted = itemTxns.slice().sort((a, b) =>
    new Date(a.date) - new Date(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
  )
  const beforeYear = sorted.filter(t => new Date(t.date) <= prevEnd)
  const withinYear = sorted.filter(t => { const dt = new Date(t.date); return dt > prevEnd && dt <= yearEnd })

  let opening
  if (beforeYear.length) {
    opening = beforeYear[beforeYear.length - 1].balanceAfter
  } else if (sorted.length) {
    const first = sorted[0]
    opening = first.balanceAfter - (first.type === 'รับ' ? first.qty : -first.qty)
  } else {
    opening = item.balance || 0
  }

  const received  = withinYear.filter(t => t.type === 'รับ').reduce((s, t) => s + t.qty, 0)
  const withdrawn = withinYear.filter(t => t.type === 'จ่าย').reduce((s, t) => s + t.qty, 0)
  const closing = opening + received - withdrawn

  return { opening, received, withdrawn, closing }
}

// Type-to-filter item picker for the entry-tab rows — a plain <select> gets unwieldy once a
// category has more than a handful of items, so this filters by name/code as you type instead.
// The dropdown is portaled to <body> with fixed positioning rather than an absolutely
// positioned child, since the table it lives in scrolls horizontally (overflow-x-auto), which
// would otherwise clip the panel vertically too (a "visible" y-axis next to a scrolling x-axis
// collapses to auto per the CSS overflow spec).
function ItemCombobox({ items, value, onSelect, placeholder }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState(null)
  const wrapRef = useRef(null)
  const inputRef = useRef(null)
  const panelRef = useRef(null) // the portaled dropdown lives outside wrapRef in the DOM tree
  const selected = items.find(i => i._id === value)

  function reposition() {
    if (inputRef.current) setRect(inputRef.current.getBoundingClientRect())
  }

  useEffect(() => {
    if (!open) return
    reposition()
    function onDocMouseDown(e) {
      if (wrapRef.current?.contains(e.target)) return
      if (panelRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [open])

  const q = query.trim().toLowerCase()
  const filtered = q
    ? items.filter(i => i.name.toLowerCase().includes(q) || String(i.code ?? '').includes(q))
    : items

  const selectedLabel = selected ? `${selected.code ? `[${selected.code}] ` : ''}${selected.name}` : ''

  return (
    <div ref={wrapRef}>
      <input
        ref={inputRef}
        className="input py-1.5"
        placeholder={placeholder}
        value={open ? query : selectedLabel}
        onFocus={() => { setQuery(''); setOpen(true) }}
        onChange={e => { setQuery(e.target.value); setOpen(true) }}
        onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur() } }}
      />
      {open && rect && createPortal(
        <div
          ref={panelRef}
          style={{ position: 'fixed', top: rect.bottom + 4, left: rect.left, width: rect.width }}
          className="z-[999] max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-lg shadow-lg">
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-xs text-gray-400">ไม่พบวัสดุที่ตรงกับ "{query}"</p>
          ) : (
            filtered.map(i => (
              <button key={i._id} type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onSelect(i); setQuery(''); setOpen(false) }}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 transition-colors ${i._id === value ? 'bg-slate-50 font-medium text-gray-800' : 'text-gray-700'}`}>
                <span>{i.code ? `[${i.code}] ` : ''}{i.name}</span>
                <span className="text-gray-400"> · คงเหลือ {(i.balance || 0).toLocaleString()} {i.unit}</span>
              </button>
            ))
          )}
        </div>,
        document.body
      )}
    </div>
  )
}

export default function ElectricalStockPage() {
  const [isAdmin, setIsAdmin]   = useState(false)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [pw, setPw]             = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [loginErr, setLoginErr] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  useEffect(() => {
    const token = sessionStorage.getItem('abt_token')
    if (!token) { setCheckingAuth(false); return }
    verifyAdmin(token)
      .then(r => { if (r.data.valid) setIsAdmin(true) })
      .catch(() => {})
      .finally(() => setCheckingAuth(false))
  }, [])

  async function handleLogin(e) {
    e.preventDefault()
    setLoginErr('')
    setLoggingIn(true)
    try {
      const r = await loginAdmin(pw)
      sessionStorage.setItem('abt_token', r.data.token)
      setIsAdmin(true)
      setPw('')
    } catch (err) {
      setLoginErr(err?.response?.status === 401 ? 'รหัสผ่านไม่ถูกต้อง' : 'ไม่สามารถเชื่อมต่อได้ กรุณาลองใหม่')
    } finally {
      setLoggingIn(false)
    }
  }

  function handleLogout() {
    const token = sessionStorage.getItem('abt_token')
    if (token) logoutAdmin(token).catch(() => {})
    sessionStorage.removeItem('abt_token')
    setIsAdmin(false)
  }

  const [tab, setTab] = useState('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [activeCategory, setActiveCategory] = useState(DEFAULT_CATEGORY)

  // Live clock in the top bar — reinforces this is a live operational screen, not a static page
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  const [items, setItems]   = useState([])
  const [txns, setTxns]     = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const [itemModal, setItemModal]     = useState(false)
  const [editingItemId, setEditingItemId] = useState(null)
  const [itemForm, setItemForm]       = useState(EMPTY_ITEM)
  const [itemSaving, setItemSaving]   = useState(false)

  const [editingTxn, setEditingTxn]   = useState(null) // the transaction being edited, or null
  const [editTxnForm, setEditTxnForm] = useState(EMPTY_TXN)
  const [editTxnSaving, setEditTxnSaving] = useState(false)
  const [editTxnError, setEditTxnError]   = useState('')

  // Shared header (type/date/party/docNo entered once) + one or more item rows — for
  // batch entries like "15 items received today on the same delivery note".
  const [entryForm, setEntryForm] = useState({ type: 'รับ', date: todayStr(), party: '', docNo: '', purpose: '', rows: [{ ...EMPTY_ENTRY_ROW }] })
  const [entrySaving, setEntrySaving]   = useState(false)
  const [entryError, setEntryError]     = useState('')
  const [entrySuccess, setEntrySuccess] = useState('')

  // Optional "แบบคำร้องงานไฟฟ้า" attached to a ไฟฟ้า withdrawal — lets the admin fill the
  // request-form fields once here instead of handwriting the paper form and then re-typing
  // the same material list again on a separate ใบเบิกวัสดุ. Only ever shown/used for ไฟฟ้า;
  // the material list itself is NOT duplicated here — it prints straight from entryForm.rows.
  const EMPTY_ELECTRICAL_REQUEST = {
    docNo: '', subject: 'ซ่อมไฟฟ้าสาธารณะ', subjectMoo: '', subjectOther: '',
    requesterName: '', requesterHouseNo: '', requesterMoo: '',
    requesterTambon: 'แม่ใส', requesterAmphoe: 'เมืองพะเยา', requesterProvince: 'พะเยา', requesterPhone: '',
    reason: '', point1: '', point2: '', point3: '',
  }
  const [showElectricalRequest, setShowElectricalRequest] = useState(false)
  const [electricalRequestForm, setElectricalRequestForm] = useState(EMPTY_ELECTRICAL_REQUEST)
  const [lastElectricalRequest, setLastElectricalRequest] = useState(null) // the request form data from the last submitted withdrawal, for the print button

  // Previously typed "รับจาก"/"จ่ายให้" names for this transaction type — powers the
  // datalist autocomplete on that field so common names don't need retyping.
  const partySuggestions = useMemo(() => {
    const seen = new Set()
    const list = []
    for (const t of txns) {
      if (t.type !== entryForm.type) continue
      const p = (t.party || '').trim()
      if (p && !seen.has(p)) { seen.add(p); list.push(p) }
    }
    return list
  }, [txns, entryForm.type])

  const [confirmState, setConfirmState] = useState(null) // { title, message, confirmLabel, onConfirm }
  const [confirmBusy, setConfirmBusy]   = useState(false)

  const currentFY = fiscalYearOf(new Date())
  const [historyYear, setHistoryYear] = useState(currentFY)
  const [historySearch, setHistorySearch] = useState('')
  const [summaryYear, setSummaryYear] = useState(currentFY)

  const [printMode, setPrintMode] = useState(null) // null | 'report' | 'withdraw' | 'ledger' | 'electricalRequest'
  const [withdrawSelection, setWithdrawSelection] = useState(new Set())
  const [withdrawPrintSource, setWithdrawPrintSource] = useState('history') // 'history' | 'entry' — which rows the withdraw slip prints
  const [lastWithdrawBatch, setLastWithdrawBatch] = useState(null) // { date, rows: [{ itemName, qty, unit }] } from the entry tab's last submitted withdrawal
  const [ledgerItem, setLedgerItem] = useState(null) // item whose full in/out history (บัญชีวัสดุ) is open

  const [signerSettings, setSignerSettings] = useState({}) // { [category]: [signer1, signer2] }, loaded from server
  const [signerModal, setSignerModal]       = useState(false)
  const [signerForm, setSignerForm]         = useState(DEFAULT_REPORT_SIGNERS_BY_CATEGORY[DEFAULT_CATEGORY])
  const [signerSaving, setSignerSaving]     = useState(false)

  useEffect(() => {
    const onAfterPrint = () => setPrintMode(null)
    window.addEventListener('afterprint', onAfterPrint)
    return () => window.removeEventListener('afterprint', onAfterPrint)
  }, [])

  function triggerPrint(mode) {
    setPrintMode(mode)
    setTimeout(() => window.print(), 50)
  }

  function toggleWithdrawSelect(id) {
    setWithdrawSelection(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // ── Editable report signers (who signs the printed report / withdraw slip) — per category ──
  const signers = signerSettings[activeCategory]
    || DEFAULT_REPORT_SIGNERS_BY_CATEGORY[activeCategory]
    || DEFAULT_REPORT_SIGNERS_BY_CATEGORY[DEFAULT_CATEGORY]

  function openSignerModal() { setSignerForm(signers); setSignerModal(true) }
  function updateSignerField(idx, field, value) {
    setSignerForm(prev => prev.map((s, i) => i === idx ? { ...s, [field]: value } : s))
  }
  async function handleSaveSigners(e) {
    e.preventDefault()
    setSignerSaving(true)
    try {
      await updateSetting(signersSettingKey(activeCategory), signerForm)
      setSignerSettings(prev => ({ ...prev, [activeCategory]: signerForm }))
      setSignerModal(false)
    } catch (err) {
      alert(err?.response?.data?.error || 'บันทึกไม่สำเร็จ')
    } finally {
      setSignerSaving(false)
    }
  }

  async function runConfirm() {
    if (!confirmState) return
    setConfirmBusy(true)
    try { await confirmState.onConfirm() }
    finally { setConfirmBusy(false); setConfirmState(null) }
  }

  async function load() {
    setLoading(true)
    try {
      const [ri, rt, rs] = await Promise.all([
        getStockItems({ all: 1 }),
        getStockTransactions({ limit: 2000 }),
        getSettings().catch(() => null),
      ])
      setItems(ri?.data || [])
      setTxns(rt?.data || [])
      const settingsData = rs?.data || {}
      const loadedSigners = {}
      CATEGORIES.forEach(c => {
        const saved = settingsData[signersSettingKey(c.key)]
        if (Array.isArray(saved) && saved.length === 2) loadedSigners[c.key] = saved
      })
      setSignerSettings(loadedSigners)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  // ── Everything below is scoped to the active category (⚡ ไฟฟ้า / 🏗️ ก่อสร้าง) ──────
  const categoryItems = useMemo(() => items.filter(i => categoryOf(i) === activeCategory), [items, activeCategory])
  const categoryItemIds = useMemo(() => new Set(categoryItems.map(i => String(i._id))), [categoryItems])
  const categoryTxns = useMemo(() => txns.filter(t => categoryItemIds.has(String(t.item))), [txns, categoryItemIds])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return categoryItems
    return categoryItems.filter(i => i.name.toLowerCase().includes(q) || String(i.code).includes(q))
  }, [categoryItems, search])

  const totalValue = useMemo(() => categoryItems.reduce((s, i) => s + (i.balance || 0) * (i.unitPrice || 0), 0), [categoryItems])
  const lowStockItems = useMemo(() => categoryItems.filter(i => (i.balance || 0) <= 0), [categoryItems])
  const lowStockCount = lowStockItems.length

  // All-time totals (not just this fiscal year) — each transaction's `amount` is qty × the
  // price it actually happened at (the item's cost at the time), so summing it stays correct
  // even after the item's current unitPrice has since changed.
  const totalReceivedValue  = useMemo(() => categoryTxns.filter(t => t.type === 'รับ').reduce((s, t) => s + (t.amount || 0), 0), [categoryTxns])
  const totalWithdrawnValue = useMemo(() => categoryTxns.filter(t => t.type === 'จ่าย').reduce((s, t) => s + (t.amount || 0), 0), [categoryTxns])

  // ── Dashboard-only derived data ─────────────────────────────────────────
  const recentTxns = useMemo(() =>
    categoryTxns.slice().sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).slice(0, 8),
    [categoryTxns])
  const todayTxnCount = useMemo(() => categoryTxns.filter(t => (t.date || '').slice(0, 10) === todayStr()).length, [categoryTxns])

  // ── Data integrity audit — across every category, not just the active one, since this is
  // meant to catch the kind of problems already found this way in practice: a transaction
  // deleted/edited before the balanceAfter cascade fix existed, a duplicate batch submission,
  // or a current balance that's drifted from what replaying the item's own transaction history
  // actually produces. Purely a read-only check — flags issues, doesn't touch any data.
  const balanceAudit = useMemo(() => {
    const results = []
    for (const item of items) {
      const itemTxns = txns
        .filter(t => String(t.item) === String(item._id))
        .slice()
        .sort((a, b) => new Date(a.date) - new Date(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0))

      const chainBreaks = []
      let currentMismatch = false
      let lastBalanceAfter = null
      if (itemTxns.length > 0) {
        let running = itemTxns[0].balanceAfter
        for (let i = 1; i < itemTxns.length; i++) {
          const t = itemTxns[i]
          const expected = t.type === 'รับ' ? running + t.qty : running - t.qty
          if (expected !== t.balanceAfter) {
            chainBreaks.push({ txn: t, expected, stored: t.balanceAfter })
          }
          running = t.balanceAfter // resync to stored value so one break doesn't cascade false positives
        }
        lastBalanceAfter = itemTxns[itemTxns.length - 1].balanceAfter
        currentMismatch = (item.balance || 0) !== lastBalanceAfter
      }

      // A ยกมา (openingBalance) that falls in a พ.ศ.-year-like range almost certainly means
      // someone typed a fiscal year into the field by mistake (e.g. confusing it with the
      // ปีงบประมาณ shown right next to it when editing) instead of a real quantity — the
      // chain/currentMismatch checks above can't catch this because the backend cascade keeps
      // everything internally consistent even when the opening value itself is wrong.
      const suspiciousOpeningBalance = item.openingBalance != null && item.openingBalance >= 2500 && item.openingBalance <= 2600

      if (chainBreaks.length > 0 || currentMismatch || suspiciousOpeningBalance) {
        results.push({ item, category: categoryOf(item), chainBreaks, currentMismatch, lastBalanceAfter, txnCount: itemTxns.length, suspiciousOpeningBalance })
      }
    }
    return results
  }, [items, txns])

  // Scoped to whichever category tab is active, so the audit panel always matches
  // what the rest of the dashboard is currently showing.
  const balanceAuditActive = useMemo(() => balanceAudit.filter(r => r.category === activeCategory), [balanceAudit, activeCategory])

  // Surfaces exactly why "มูลค่าคงเหลือรวม" (valued at each item's CURRENT unitPrice) never
  // has to equal "มูลค่ารับเข้าสะสม" minus "มูลค่าเบิกจ่ายสะสม" (each valued at whatever price
  // was actually in effect when that transaction happened — last-cost, see postTxnRow/the
  // backend's /stock-transactions route): a item's unitPrice changing on one รับ shifts the
  // running balance's valuation going forward without rewriting any past transaction's amount.
  const priceChangeAudit = useMemo(() => {
    const results = []
    for (const item of items) {
      const receives = txns
        .filter(t => String(t.item) === String(item._id) && t.type === 'รับ')
        .slice()
        .sort((a, b) => new Date(a.date) - new Date(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
      const changes = []
      for (let i = 1; i < receives.length; i++) {
        if (receives[i].unitPrice !== receives[i - 1].unitPrice) {
          changes.push({ from: receives[i - 1].unitPrice, to: receives[i].unitPrice, txn: receives[i] })
        }
      }
      if (changes.length > 0) results.push({ item, category: categoryOf(item), changes })
    }
    return results
  }, [items, txns])
  const priceChangeAuditActive = useMemo(() => priceChangeAudit.filter(r => r.category === activeCategory), [priceChangeAudit, activeCategory])

  // ── Years available for the dropdowns (from transaction dates + current FY, always) ──
  const availableYears = useMemo(() => {
    const set = new Set([currentFY])
    categoryTxns.forEach(t => set.add(fiscalYearOf(t.date)))
    set.add(summaryYear)
    set.add(historyYear)
    return Array.from(set).sort((a, b) => b - a)
  }, [categoryTxns, currentFY, summaryYear, historyYear])

  const historyFiltered = useMemo(() => categoryTxns.filter(t => fiscalYearOf(t.date) === historyYear), [categoryTxns, historyYear])

  // Search across item name / party / document no. — narrows what's shown in the table without
  // touching historyFiltered itself, since the "ใบเบิกวัสดุ" withdraw-row selection (below) is
  // meant to survive a search term being typed, cleared, or changed.
  const historySearched = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    if (!q) return historyFiltered
    return historyFiltered.filter(t =>
      (t.itemName || '').toLowerCase().includes(q) ||
      (t.party || '').toLowerCase().includes(q) ||
      (t.docNo || '').toLowerCase().includes(q)
    )
  }, [historyFiltered, historySearch])

  useEffect(() => { setWithdrawSelection(new Set()) }, [historyYear, activeCategory])

  const selectedWithdrawRows = useMemo(
    () => historyFiltered.filter(t => t.type === 'จ่าย' && withdrawSelection.has(t._id)),
    [historyFiltered, withdrawSelection]
  )

  // The withdraw slip prints either the history tab's checked rows, or (right after a batch
  // withdrawal) the rows just submitted from the entry tab — whichever was triggered last.
  const withdrawPrintRows = withdrawPrintSource === 'entry' && lastWithdrawBatch ? lastWithdrawBatch.rows : selectedWithdrawRows
  const withdrawPrintDate = withdrawPrintSource === 'entry' && lastWithdrawBatch
    ? lastWithdrawBatch.date
    : (selectedWithdrawRows.length && new Set(selectedWithdrawRows.map(t => new Date(t.date).toDateString())).size === 1
        ? selectedWithdrawRows[0].date
        : null)
  const withdrawPrintDateLabel = withdrawPrintDate ? thaiDateShort(withdrawPrintDate) : '.......................'
  const electricalRequestDateLabel = withdrawPrintDate ? thaiDateLong(withdrawPrintDate) : '........ เดือน .................... พ.ศ. ..........'
  const withdrawPrintPurpose = withdrawPrintSource === 'entry' && lastWithdrawBatch ? lastWithdrawBatch.purpose : ''

  // Full in/out history for one item (บัญชีวัสดุ) — oldest first, running balance from each txn
  const ledgerTxns = useMemo(() => {
    if (!ledgerItem) return []
    return txns
      .filter(t => String(t.item) === String(ledgerItem._id))
      .slice()
      .sort((a, b) => new Date(a.date) - new Date(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
  }, [txns, ledgerItem])

  // Balance the item had before its very first recorded transaction (ยอดยกมา). Once an admin
  // has explicitly set it, it's stored on the item (openingBalance) and used directly — editing
  // it re-cascades every later balanceAfter server-side. Until then it's derived by undoing the
  // first transaction's own delta from its stored balanceAfter, same technique used for the
  // fiscal-year opening balance in computeItemYear above.
  const ledgerOpeningBalance = useMemo(() => {
    if (ledgerItem?.openingBalance != null) return ledgerItem.openingBalance
    if (ledgerTxns.length === 0) return ledgerItem?.balance || 0
    const first = ledgerTxns[0]
    return first.balanceAfter - (first.type === 'รับ' ? first.qty : -first.qty)
  }, [ledgerTxns, ledgerItem])

  // ── Editing ยกมา (opening balance) from the ledger modal ──────────────────
  const [editingOpeningBalance, setEditingOpeningBalance] = useState(false)
  const [openingBalanceInput, setOpeningBalanceInput] = useState('')
  const [openingBalanceSaving, setOpeningBalanceSaving] = useState(false)
  const [openingBalanceError, setOpeningBalanceError] = useState('')
  useEffect(() => { setEditingOpeningBalance(false); setOpeningBalanceError('') }, [ledgerItem?._id])

  function openEditOpeningBalance() {
    setOpeningBalanceInput(String(ledgerOpeningBalance))
    setOpeningBalanceError('')
    setEditingOpeningBalance(true)
  }

  async function handleSaveOpeningBalance() {
    const val = Number(openingBalanceInput)
    if (openingBalanceInput.trim() === '' || isNaN(val)) {
      setOpeningBalanceError('กรุณากรอกตัวเลข')
      return
    }
    setOpeningBalanceSaving(true)
    setOpeningBalanceError('')
    try {
      const { data } = await updateStockItem(ledgerItem._id, { openingBalance: val })
      setLedgerItem(data)
      setEditingOpeningBalance(false)
      await load()
    } catch (err) {
      setOpeningBalanceError(err?.response?.data?.error || 'บันทึกไม่สำเร็จ')
    } finally {
      setOpeningBalanceSaving(false)
    }
  }

  const yearSummaryRows = useMemo(() => {
    const yearEnd = fiscalYearEnd(summaryYear).getTime()
    return categoryItems
      .map(item => {
        const itemTxns = txns.filter(t => String(t.item) === String(item._id))
        // An item "existed" by this fiscal year if it has a transaction dated on or before
        // the year's end — not whether its database row was created by then. Backdated entry
        // (adding an item today with its first transaction dated months ago) means createdAt
        // reflects today, not when the item's history actually starts, which silently dropped
        // such items from every report year before the one they were entered in.
        const earliestTxnTime = itemTxns.length > 0
          ? Math.min(...itemTxns.map(t => new Date(t.date).getTime()))
          : null
        const existedThisYear = earliestTxnTime !== null
          ? earliestTxnTime <= yearEnd
          : new Date(item.createdAt || 0).getTime() <= yearEnd
        if (!existedThisYear) return null
        const calc = computeItemYear(item, itemTxns, summaryYear)
        return { item, ...calc }
      })
      .filter(Boolean)
      .sort((a, b) => (a.item.code || 0) - (b.item.code || 0))
  }, [categoryItems, txns, summaryYear])

  const yearTotals = useMemo(() => yearSummaryRows.reduce((acc, r) => ({
    opening:  acc.opening + r.opening,
    received: acc.received + r.received,
    withdrawn: acc.withdrawn + r.withdrawn,
    closing:  acc.closing + r.closing,
    value:    acc.value + r.closing * (r.item.unitPrice || 0),
  }), { opening: 0, received: 0, withdrawn: 0, closing: 0, value: 0 }), [yearSummaryRows])

  function handleExportExcel() {
    const rows = yearSummaryRows.map(r => ({
      'รหัส': r.item.code,
      'รายการ': r.item.name,
      'หน่วย': r.item.unit,
      'ยกมา': r.opening,
      'รับ': r.received,
      'จ่าย': r.withdrawn,
      'คงเหลือ': r.closing,
      'ราคา/หน่วย': r.item.unitPrice || 0,
      'จำนวนเงิน': r.closing * (r.item.unitPrice || 0),
    }))
    rows.push({
      'รหัส': '', 'รายการ': 'รวม', 'หน่วย': '', 'ยกมา': yearTotals.opening,
      'รับ': yearTotals.received, 'จ่าย': yearTotals.withdrawn, 'คงเหลือ': yearTotals.closing,
      'ราคา/หน่วย': '', 'จำนวนเงิน': yearTotals.value,
    })
    const sheet = XLSX.utils.json_to_sheet(rows)
    sheet['!cols'] = [{ wch: 6 }, { wch: 36 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 14 }]
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, 'รายงานวัสดุคงเหลือ')
    XLSX.writeFile(workbook, `รายงานวัสดุคงเหลือ_${activeCategory}_${summaryYear}.xlsx`)
  }

  // ── Item add/edit/delete ────────────────────────────────────────────────
  function openAddItem() { setEditingItemId(null); setItemForm({ ...EMPTY_ITEM, category: activeCategory }); setItemModal(true) }
  function openEditItem(item) {
    setEditingItemId(item._id)
    setItemForm({
      code: item.code ?? '', name: item.name ?? '', unit: item.unit ?? '',
      unitPrice: item.unitPrice ?? '', balance: item.balance ?? '', category: categoryOf(item),
    })
    setItemModal(true)
  }

  async function handleSaveItem(e) {
    e.preventDefault()
    setItemSaving(true)
    try {
      if (editingItemId) {
        await updateStockItem(editingItemId, {
          code: Number(itemForm.code) || 0,
          name: itemForm.name.trim(),
          unit: itemForm.unit.trim(),
          unitPrice: Number(itemForm.unitPrice) || 0,
          category: itemForm.category || DEFAULT_CATEGORY,
        })
      } else {
        await createStockItem({
          code: Number(itemForm.code) || 0,
          name: itemForm.name.trim(),
          unit: itemForm.unit.trim(),
          unitPrice: Number(itemForm.unitPrice) || 0,
          balance: Number(itemForm.balance) || 0,
          category: itemForm.category || DEFAULT_CATEGORY,
        })
      }
      setItemModal(false)
      await load()
    } catch (err) {
      alert(err?.response?.data?.error || 'บันทึกไม่สำเร็จ')
    } finally {
      setItemSaving(false)
    }
  }

  function handleDeleteItem(item) {
    setConfirmState({
      title: 'ลบวัสดุ',
      message: `ลบวัสดุ "${item.name}" ออกจากระบบ? ประวัติการรับ-จ่ายของรายการนี้จะถูกลบไปด้วย`,
      confirmLabel: 'ลบวัสดุ',
      onConfirm: async () => {
        try {
          await deleteStockItem(item._id)
          await load()
        } catch (err) {
          alert(err?.response?.data?.error || 'ลบไม่สำเร็จ')
        }
      },
    })
  }

  // ── Dedicated "บันทึกรับ-จ่าย" tab — a full data-entry screen (not a popup) that batches
  // several items under one shared type/date/party/docNo, for cases like "15 items received
  // today on the same delivery note" where re-typing that header per item is wasted effort.
  // `item` is optional — quick-entry buttons elsewhere on the page (dashboard, registry
  // rows) jump here pre-filled with a single row already picked, instead of a blank form.
  function goEntry(item, type) {
    setEntryForm({
      type, date: todayStr(), party: '', docNo: '',
      rows: [{ ...EMPTY_ENTRY_ROW, itemId: item?._id || '', unitPrice: item ? String(item.unitPrice ?? '') : '' }],
    })
    setEntryError('')
    setEntrySuccess('')
    setTab('entry')
  }

  function addEntryRow() {
    setEntryForm(f => ({ ...f, rows: [...f.rows, { ...EMPTY_ENTRY_ROW }] }))
  }
  function removeEntryRow(idx) {
    setEntryForm(f => ({ ...f, rows: f.rows.length > 1 ? f.rows.filter((_, i) => i !== idx) : f.rows }))
  }
  function updateEntryRow(idx, patch) {
    setEntryForm(f => ({ ...f, rows: f.rows.map((r, i) => i === idx ? { ...r, ...patch } : r) }))
  }

  // header carries the shared type/date/party/docNo; row carries the per-item fields.
  function postTxnRow(header, row) {
    return createStockTransaction({
      itemId: row.itemId,
      type: header.type,
      qty: Number(row.qty),
      date: header.date || undefined,
      party: header.party.trim(),
      docNo: header.docNo.trim(),
      note: row.note.trim(),
      // Only meaningful for a receive — the backend ignores it for a withdrawal, which
      // always values out at the item's current cost.
      unitPrice: header.type === 'รับ' && row.unitPrice !== '' ? Number(row.unitPrice) : undefined,
    })
  }

  async function handleSubmitEntry(e) {
    e.preventDefault()
    // The disabled={entrySaving} button prop guards against a second click once React has
    // re-rendered, but a fast double-tap can fire both click events before that paint lands —
    // this re-entry guard closes that gap so a rushed double-tap can't post the same batch twice.
    if (entrySaving) return
    setEntryError('')
    setEntrySuccess('')
    const validRows = entryForm.rows.filter(r => r.itemId && Number(r.qty) > 0)
    if (validRows.length === 0) {
      setEntryError('กรุณาเลือกวัสดุและระบุจำนวนอย่างน้อย 1 รายการ')
      return
    }
    setEntrySaving(true)
    let savedCount = 0
    try {
      // Sequential, not Promise.all — several rows can share the same item, and each
      // transaction's balance/cost update depends on the previous one having landed.
      for (const row of validRows) {
        await postTxnRow(entryForm, row)
        savedCount++
      }
      setEntrySuccess(`บันทึก${entryForm.type === 'รับ' ? 'รับเข้า' : 'เบิกจ่าย'}สำเร็จ ${savedCount} รายการ`)
      if (entryForm.type === 'จ่าย') {
        setLastWithdrawBatch({
          date: entryForm.date,
          purpose: entryForm.purpose,
          rows: validRows.map(row => {
            const item = items.find(i => i._id === row.itemId)
            return { itemName: item?.name || '', qty: Number(row.qty), unit: item?.unit || '' }
          }),
        })
        setLastElectricalRequest(
          activeCategory === 'วัสดุไฟฟ้า' && showElectricalRequest ? electricalRequestForm : null
        )
      }
      setEntryForm(f => ({ ...f, party: '', docNo: '', purpose: '', rows: [{ ...EMPTY_ENTRY_ROW }] }))
      setElectricalRequestForm(EMPTY_ELECTRICAL_REQUEST)
      setShowElectricalRequest(false)
      await load()
    } catch (err) {
      const reason = err?.response?.data?.error || 'บันทึกไม่สำเร็จ'
      setEntryError(savedCount > 0
        ? `บันทึกไปแล้ว ${savedCount} รายการ ก่อนเกิดข้อผิดพลาด: ${reason} — รายการที่บันทึกแล้วจะไม่ถูกยกเลิกอัตโนมัติ ตรวจสอบได้ที่ประวัติรับ-จ่าย`
        : reason)
      await load()
    } finally {
      setEntrySaving(false)
    }
  }

  function handleDeleteTxn(txn) {
    setConfirmState({
      title: 'ยกเลิกรายการ',
      message: `ยกเลิกรายการ "${txn.type}" ${txn.itemName} จำนวน ${txn.qty} ${txn.unit}? ยอดคงเหลือจะถูกปรับคืน`,
      confirmLabel: 'ยกเลิกรายการ',
      onConfirm: async () => {
        try {
          await deleteStockTransaction(txn._id)
          await load()
        } catch (err) {
          alert(err?.response?.data?.error || 'ยกเลิกไม่สำเร็จ')
        }
      },
    })
  }

  // Which item the transaction belongs to isn't editable here — switching items would mean
  // adjusting two items' balances in one edit, so that case is still delete-and-re-add via
  // the entry form, same as picking the wrong item entirely.
  function openEditTxn(txn) {
    setEditTxnForm({
      type: txn.type,
      date: new Date(txn.date).toISOString().slice(0, 10),
      party: txn.party || '',
      docNo: txn.docNo || '',
      qty: String(txn.qty),
      unitPrice: txn.type === 'รับ' ? String(txn.unitPrice ?? '') : '',
      note: txn.note || '',
    })
    setEditTxnError('')
    setEditingTxn(txn)
  }

  async function handleSaveEditTxn(e) {
    e.preventDefault()
    if (editTxnSaving) return
    setEditTxnError('')
    const qtyNum = Number(editTxnForm.qty)
    if (!qtyNum || qtyNum <= 0) {
      setEditTxnError('จำนวนต้องมากกว่า 0')
      return
    }
    setEditTxnSaving(true)
    try {
      await updateStockTransaction(editingTxn._id, {
        type: editTxnForm.type,
        qty: qtyNum,
        date: editTxnForm.date,
        party: editTxnForm.party.trim(),
        docNo: editTxnForm.docNo.trim(),
        note: editTxnForm.note.trim(),
        unitPrice: editTxnForm.type === 'รับ' && editTxnForm.unitPrice !== '' ? Number(editTxnForm.unitPrice) : undefined,
      })
      setEditingTxn(null)
      await load()
    } catch (err) {
      setEditTxnError(err?.response?.data?.error || 'บันทึกไม่สำเร็จ')
    } finally {
      setEditTxnSaving(false)
    }
  }

  const entryRecent = useMemo(() =>
    categoryTxns.filter(t => t.type === entryForm.type)
      .sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 8),
    [categoryTxns, entryForm.type])

  const entryRowTotals = useMemo(() => entryForm.rows.reduce((acc, r) => {
    const item = items.find(i => i._id === r.itemId)
    const qty = Number(r.qty) || 0
    const price = r.unitPrice !== '' ? Number(r.unitPrice) || 0 : (item?.unitPrice || 0)
    return { qty: acc.qty + (item ? qty : 0), amount: acc.amount + (item ? qty * price : 0) }
  }, { qty: 0, amount: 0 }), [entryForm.rows, items])

  // Standalone page (no site header/sidebar — see App.jsx) with its own login wall: the whole
  // page requires the admin password to view at all, not just to edit.
  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-400 text-sm">
        กำลังตรวจสอบสิทธิ์...
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="card w-full max-w-sm">
          <div className="section-head">
            <h2 className="text-sm font-semibold">🔐 เข้าสู่ระบบเจ้าหน้าที่</h2>
          </div>
          <form onSubmit={handleLogin} className="p-4 space-y-3">
            <p className="text-xs text-gray-400">บัญชีวัสดุ กองช่าง · กองคลัง · กองสาธารณสุข — ใช้รหัสผ่านเดียวกับผู้ดูแลระบบ</p>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                className="input pr-12"
                placeholder="รหัสผ่าน"
                autoFocus
                value={pw}
                onChange={e => { setPw(e.target.value); setLoginErr('') }}
              />
              <button type="button" onClick={() => setShowPw(v => !v)} tabIndex={-1}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600">
                {showPw ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
            {loginErr && <p className="text-xs text-red-500">⚠️ {loginErr}</p>}
            <button type="submit" disabled={loggingIn || !pw} className="btn-primary w-full disabled:opacity-50">
              {loggingIn ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-100 flex" style={{ fontFamily: "'Sarabun', sans-serif" }}>

      {/* ── Sidebar (desktop) ── */}
      <aside className="hidden lg:flex w-56 flex-shrink-0 bg-slate-900 text-slate-300 flex-col">
        <div className="px-5 py-5 border-b border-slate-800">
          <p className="text-white font-bold text-base leading-snug">ระบบคลังวัสดุ<br />อบต.แม่ใส</p>
        </div>
        <div className="px-3 py-3 border-b border-slate-800 flex flex-col gap-1.5">
          {CATEGORIES.map(c => (
            <button key={c.key} onClick={() => setActiveCategory(c.key)}
              className={`text-left text-[11px] font-semibold px-3 py-2 rounded-lg transition-colors ${
                activeCategory === c.key ? 'bg-amber-400 text-slate-900' : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white'
              }`}>
              {c.icon} {c.label}
            </button>
          ))}
        </div>
        <nav className="flex-1 py-3">
          {NAV.map(n => (
            <button key={n.key} onClick={() => setTab(n.key)}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-medium transition-colors border-l-2 ${
                tab === n.key
                  ? 'bg-slate-800 text-white border-amber-400'
                  : 'text-slate-400 border-transparent hover:bg-slate-800/60 hover:text-white'
              }`}>
              <span className="text-base">{n.icon}</span>{n.label}
            </button>
          ))}
        </nav>
        <div className="px-5 py-4 border-t border-slate-800">
          <button onClick={handleLogout}
            className="w-full flex items-center gap-2 text-[11px] text-slate-400 hover:text-red-400 transition-colors">
            🚪 ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* ── Sidebar (mobile) — slide-over drawer, toggled by the hamburger in the top bar ── */}
      <div className={`fixed inset-0 z-[70] lg:hidden transition-opacity duration-300 ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}>
        <div className={`absolute inset-0 bg-slate-900 text-slate-300 flex flex-col transition-transform duration-300 ease-out ${
            sidebarOpen ? 'translate-x-0' : 'translate-x-full'
          }`}>
          <div className="px-5 py-5 border-b border-slate-800 flex items-center justify-between gap-2">
            <p className="text-white font-bold text-base leading-snug">ระบบคลังวัสดุ<br />อบต.แม่ใส</p>
            <button onClick={() => setSidebarOpen(false)} className="text-slate-400 hover:text-white text-xl flex-shrink-0" aria-label="ปิดเมนู">×</button>
          </div>
          <div className="px-3 py-3 border-b border-slate-800 flex flex-col gap-1.5">
            {CATEGORIES.map(c => (
              <button key={c.key} onClick={() => setActiveCategory(c.key)}
                className={`text-left text-xs font-semibold px-3 py-2.5 rounded-lg transition-colors ${
                  activeCategory === c.key ? 'bg-amber-400 text-slate-900' : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white'
                }`}>
                {c.icon} {c.label}
              </button>
            ))}
          </div>
          <nav className="flex-1 py-3 overflow-y-auto">
            {NAV.map(n => (
              <button key={n.key} onClick={() => { setTab(n.key); setSidebarOpen(false) }}
                className={`w-full flex items-center gap-3 px-5 py-3 text-sm font-medium transition-colors border-l-2 ${
                  tab === n.key
                    ? 'bg-slate-800 text-white border-amber-400'
                    : 'text-slate-400 border-transparent hover:bg-slate-800/60 hover:text-white'
                }`}>
                <span className="text-base">{n.icon}</span>{n.label}
              </button>
            ))}
          </nav>
          <div className="px-5 py-4 border-t border-slate-800">
            <button onClick={handleLogout}
              className="w-full flex items-center gap-2 text-[11px] text-slate-400 hover:text-red-400 transition-colors">
              🚪 ออกจากระบบ
            </button>
          </div>
        </div>
      </div>

      {/* ── Main ── */}
      <div className="flex-1 min-w-0 flex flex-col">

        {/* Top bar */}
        <div className="bg-white border-b border-gray-200 px-3 sm:px-6 py-3 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm font-bold text-gray-800 truncate">{NAV.find(n => n.key === tab)?.icon} {NAV.find(n => n.key === tab)?.label}</h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
              {CATEGORIES.find(c => c.key === activeCategory)?.icon} {CATEGORIES.find(c => c.key === activeCategory)?.label}
            </span>
          </div>
          <div className="flex items-center gap-3 sm:gap-4 text-xs text-gray-500">
            <span className="hidden sm:flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-500 inline-block animate-pulse" />
              ออนไลน์
            </span>
            <span className="hidden md:inline">{now.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })}</span>
            <span className="font-mono font-semibold text-gray-700 tabular-nums">{now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' })}</span>
            <button onClick={() => setSidebarOpen(true)}
              className="lg:hidden flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 active:bg-gray-200 transition-colors text-lg"
              aria-label="เปิดเมนู">
              ☰
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 lg:p-6">

      {/* ── TAB: แดชบอร์ด ── */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          {/* KPI cards — row 1: counts, row 2: values */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <p className="text-2xl font-bold text-slate-800">{categoryItems.length}</p>
              <p className="text-xs text-gray-400 mt-1">รายการวัสดุทั้งหมด</p>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <p className="text-2xl font-bold text-amber-500">{todayTxnCount}</p>
              <p className="text-xs text-gray-400 mt-1">รายการเคลื่อนไหววันนี้</p>
            </div>
            <div className={`bg-white rounded-xl shadow-sm border p-4 ${lowStockCount > 0 ? 'border-red-200' : 'border-gray-100'}`}>
              <p className={`text-2xl font-bold ${lowStockCount > 0 ? 'text-red-500' : 'text-slate-800'}`}>{lowStockCount}</p>
              <p className="text-xs text-gray-400 mt-1">รายการหมดสต๊อก</p>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <p className="text-2xl font-bold text-blue-600">฿{totalValue.toLocaleString()}</p>
              <p className="text-xs text-gray-400 mt-1">มูลค่าคงเหลือรวม</p>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <p className="text-2xl font-bold text-green-600">฿{totalReceivedValue.toLocaleString()}</p>
              <p className="text-xs text-gray-400 mt-1">มูลค่ารับเข้าสะสม</p>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <p className="text-2xl font-bold text-orange-600">฿{totalWithdrawnValue.toLocaleString()}</p>
              <p className="text-xs text-gray-400 mt-1">มูลค่าเบิกจ่ายสะสม</p>
            </div>
          </div>

          {/* Quick entry */}
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => goEntry(null, 'รับ')}
              className="bg-white rounded-xl shadow-sm border border-gray-100 hover:border-green-300 hover:shadow-md transition-all p-4 flex items-center gap-3 text-left">
              <span className="w-11 h-11 rounded-full bg-green-50 flex items-center justify-center text-xl flex-shrink-0">📥</span>
              <div>
                <p className="text-sm font-semibold text-gray-700">รับวัสดุเข้า</p>
                <p className="text-[11px] text-gray-400">บันทึกรายการรับวัสดุใหม่</p>
              </div>
            </button>
            <button onClick={() => goEntry(null, 'จ่าย')}
              className="bg-white rounded-xl shadow-sm border border-gray-100 hover:border-amber-300 hover:shadow-md transition-all p-4 flex items-center gap-3 text-left">
              <span className="w-11 h-11 rounded-full bg-amber-50 flex items-center justify-center text-xl flex-shrink-0">📤</span>
              <div>
                <p className="text-sm font-semibold text-gray-700">เบิกจ่ายวัสดุ</p>
                <p className="text-[11px] text-gray-400">บันทึกรายการเบิกจ่าย</p>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent activity */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-xs font-bold text-gray-700">🕐 ความเคลื่อนไหวล่าสุด</h2>
                <button onClick={() => setTab('history')} className="text-[11px] text-blue-600 hover:underline">ดูทั้งหมด →</button>
              </div>
              {recentTxns.length === 0 ? (
                <p className="text-center text-gray-400 text-xs py-8">ยังไม่มีรายการเคลื่อนไหว</p>
              ) : (
                <ul className="divide-y divide-gray-50">
                  {recentTxns.map(t => (
                    <li key={t._id} className="px-4 py-2.5 flex items-center gap-2.5 text-xs">
                      <span className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[10px] font-bold ${t.type === 'รับ' ? 'bg-green-50 text-green-600' : 'bg-amber-50 text-amber-600'}`}>
                        {t.type === 'รับ' ? '↓' : '↑'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-gray-700 truncate">{t.itemName}</p>
                        <p className="text-[10px] text-gray-400">{new Date(t.date).toLocaleDateString('th-TH')} · {t.party || 'ไม่ระบุ'}</p>
                      </div>
                      <span className="text-gray-500 font-medium flex-shrink-0">{t.type === 'รับ' ? '+' : '-'}{t.qty.toLocaleString()} {t.unit}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Low stock alert */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-xs font-bold text-gray-700">⚠️ วัสดุหมดสต๊อก</h2>
                <button onClick={() => setTab('registry')} className="text-[11px] text-blue-600 hover:underline">ดูทั้งหมด →</button>
              </div>
              {lowStockItems.length === 0 ? (
                <p className="text-center text-gray-400 text-xs py-8">ไม่มีวัสดุหมดสต๊อกในขณะนี้ 🎉</p>
              ) : (
                <ul className="divide-y divide-gray-50">
                  {lowStockItems.slice(0, 8).map(item => (
                    <li key={item._id} className="px-4 py-2.5 flex items-center justify-between gap-2.5 text-xs">
                      <span className="text-gray-700 truncate">{item.name}</span>
                      <button onClick={() => goEntry(item, 'รับ')}
                        className="text-[10px] px-2 py-1 rounded-md bg-green-50 text-green-600 hover:bg-green-100 font-medium transition-colors flex-shrink-0">
                        รับเข้า
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Data integrity audit — admin-only, read-only, scoped to the active category tab */}
          {isAdmin && (
            <div className={`bg-white rounded-xl shadow-sm border overflow-hidden ${balanceAuditActive.length > 0 ? 'border-red-200' : 'border-gray-100'}`}>
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-xs font-bold text-gray-700">
                  🔍 ตรวจสอบความถูกต้องของยอดคงเหลือ — {CATEGORIES.find(c => c.key === activeCategory)?.icon} {CATEGORIES.find(c => c.key === activeCategory)?.label}
                </h2>
                {balanceAuditActive.length > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-50 text-red-600 font-semibold">
                    พบ {balanceAuditActive.length} รายการ
                  </span>
                )}
              </div>
              {balanceAuditActive.length === 0 ? (
                <p className="text-center text-gray-400 text-xs py-8">✅ ไม่พบข้อมูลยอดคงเหลือที่ไม่ตรงกันในหมวดนี้</p>
              ) : (
                <ul className="divide-y divide-gray-50">
                  {balanceAuditActive.map(({ item, chainBreaks, currentMismatch, lastBalanceAfter, txnCount, suspiciousOpeningBalance }) => (
                    <li key={item._id} className="px-4 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-gray-800">[{item.code}] {item.name}</span>
                        <button onClick={() => setLedgerItem(item)}
                          className="text-[10px] px-2 py-1 rounded-md bg-slate-50 text-slate-600 hover:bg-slate-100 font-medium transition-colors flex-shrink-0">
                          📇 ดูบัญชี
                        </button>
                      </div>
                      <p className="text-gray-400 text-[11px] mb-1">{txnCount} รายการเคลื่อนไหว</p>
                      {suspiciousOpeningBalance && (
                        <p className="text-purple-600">
                          ยอดยกมา ({item.openingBalance.toLocaleString()}) ดูคล้ายเลขปีงบประมาณมากกว่าจำนวนจริง — เช็คและแก้ไขผ่านปุ่ม ✏️ แก้ไข ในหน้าบัญชีวัสดุ
                        </p>
                      )}
                      {currentMismatch && (
                        <p className="text-red-600">
                          ยอดคงเหลือปัจจุบันในทะเบียน ({(item.balance || 0).toLocaleString()}) ไม่ตรงกับยอดจากรายการล่าสุดในประวัติ ({lastBalanceAfter.toLocaleString()})
                        </p>
                      )}
                      {chainBreaks.map((b, i) => (
                        <p key={i} className="text-amber-600">
                          {new Date(b.txn.date).toLocaleDateString('th-TH')} — "{b.txn.type}" {b.txn.qty.toLocaleString()} {b.txn.unit}: ยอดคงเหลือที่บันทึกไว้ ({b.stored.toLocaleString()}) ไม่ตรงกับยอดที่ควรจะเป็นตามรายการก่อนหน้า ({b.expected.toLocaleString()})
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Why มูลค่ารับเข้าสะสม/มูลค่าเบิกจ่ายสะสม don't have to net out to มูลค่าคงเหลือรวม:
              lists every item whose unitPrice changed between one รับ and the next (last-cost
              valuation — see priceChangeAudit above), with old → new price and when. */}
          {isAdmin && (
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-xs font-bold text-gray-700">
                  💰 ประวัติราคาต่อหน่วยที่เปลี่ยน — {CATEGORIES.find(c => c.key === activeCategory)?.icon} {CATEGORIES.find(c => c.key === activeCategory)?.label}
                </h2>
                {priceChangeAuditActive.length > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-semibold">
                    {priceChangeAuditActive.length} รายการ
                  </span>
                )}
              </div>
              {priceChangeAuditActive.length === 0 ? (
                <p className="text-center text-gray-400 text-xs py-8">ไม่พบวัสดุที่ราคา/หน่วยเคยเปลี่ยนในหมวดนี้</p>
              ) : (
                <>
                  <p className="px-4 pt-3 text-[11px] text-gray-400">
                    นี่คือสาเหตุที่มูลค่ารับเข้าสะสม/เบิกจ่ายสะสม ไม่จำเป็นต้องหักลบกันแล้วเท่ากับมูลค่าคงเหลือรวมพอดี — แต่ละรายการด้านล่างบันทึกด้วยราคา ณ ตอนนั้นจริง ส่วนมูลค่าคงเหลือรวมคิดจากราคาปัจจุบันล่าสุดของวัสดุ
                  </p>
                  <ul className="divide-y divide-gray-50">
                    {priceChangeAuditActive.map(({ item, changes }) => (
                      <li key={item._id} className="px-4 py-3 text-xs">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold text-gray-800">[{item.code}] {item.name}</span>
                          <button onClick={() => setLedgerItem(item)}
                            className="text-[10px] px-2 py-1 rounded-md bg-slate-50 text-slate-600 hover:bg-slate-100 font-medium transition-colors flex-shrink-0">
                            📇 ดูบัญชี
                          </button>
                        </div>
                        {changes.map((c, i) => (
                          <p key={i} className="text-blue-600">
                            {new Date(c.txn.date).toLocaleDateString('th-TH')} — ราคา/หน่วยเปลี่ยนจาก {money2(c.from)} เป็น {money2(c.to)} บาท (รับเข้า {c.txn.qty.toLocaleString()} {c.txn.unit})
                          </p>
                        ))}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── TAB: บันทึกรับ-จ่าย (dedicated data-entry screen, not a popup) ── */}
      {tab === 'entry' && (
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          {/* Entry form — one shared type/date/party/docNo header, then a row per item so a
              whole delivery note or requisition can be logged in one submit. Takes the
              remaining width so it isn't squeezed by the recent-entries sidebar. */}
          <div className="w-full lg:flex-1 lg:min-w-0 bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h2 className="text-xs font-bold text-gray-700">✍️ บันทึกรายการรับ-จ่ายวัสดุ</h2>
            </div>
            <div className="p-4">
              <div className="flex rounded-lg overflow-hidden border border-gray-200 mb-4 max-w-md">
                {[['รับ', '📥 รับเข้า'], ['จ่าย', '📤 เบิกจ่าย']].map(([v, l]) => (
                  <button key={v} type="button"
                    onClick={() => {
                      setEntryForm(f => ({ ...f, type: v }))
                      setEntryError('')
                      setEntrySuccess('')
                      if (v !== 'จ่าย') setLastWithdrawBatch(null)
                    }}
                    className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                      entryForm.type === v
                        ? (v === 'รับ' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white')
                        : 'bg-white text-gray-500 hover:bg-gray-50'
                    }`}>
                    {l}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmitEntry} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="form-label">วันที่</label>
                    <ThaiDateInput value={entryForm.date}
                      onChange={d => setEntryForm(f => ({ ...f, date: d }))} />
                  </div>
                  <div>
                    <label className="form-label">{entryForm.type === 'รับ' ? 'รับจาก' : 'จ่ายให้ / ผู้เบิก'}</label>
                    <input className="input" value={entryForm.party} list="party-suggestions"
                      onChange={e => setEntryForm(f => ({ ...f, party: e.target.value }))}
                      placeholder={entryForm.type === 'รับ' ? 'เช่น ร้านค้า / ผู้จำหน่าย' : 'เช่น ชื่อผู้เบิก / งานที่ใช้'} />
                    <datalist id="party-suggestions">
                      {partySuggestions.map(p => <option key={p} value={p} />)}
                    </datalist>
                  </div>
                  <div>
                    <label className="form-label">เลขที่เอกสาร <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                    <input className="input" value={entryForm.docNo}
                      onChange={e => setEntryForm(f => ({ ...f, docNo: e.target.value }))} placeholder="เช่น พ.001/2569" />
                  </div>
                  {entryForm.type === 'จ่าย' && (
                    <div className="sm:col-span-3">
                      <label className="form-label">เพื่อใช้ในงาน <span className="text-gray-400 font-normal">(ไม่บังคับ — แสดงในใบเบิกวัสดุที่พิมพ์)</span></label>
                      <input className="input" value={entryForm.purpose}
                        onChange={e => setEntryForm(f => ({ ...f, purpose: e.target.value }))}
                        placeholder="เช่น ซ่อมไฟฟ้าส่องสว่างสาธารณะ หมู่ 5" />
                    </div>
                  )}
                </div>

                {entryForm.type === 'จ่าย' && activeCategory === 'วัสดุไฟฟ้า' && (
                  <div className="border border-gray-100 rounded-lg overflow-hidden">
                    <button type="button" onClick={() => setShowElectricalRequest(v => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 text-xs font-semibold text-gray-600 hover:bg-gray-100">
                      <span>📋 แนบแบบคำร้องงานไฟฟ้า <span className="text-gray-400 font-normal">(ไม่บังคับ — กรอกครั้งเดียว พิมพ์ได้ทั้งแบบคำร้องและใบเบิกวัสดุ ไม่ต้องคีย์รายการวัสดุซ้ำ)</span></span>
                      <span>{showElectricalRequest ? '▲' : '▼'}</span>
                    </button>
                    {showElectricalRequest && (
                      <div className="p-3 space-y-3 border-t border-gray-100">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="form-label">ที่พิเศษ/เลขที่ <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                            <input className="input" value={electricalRequestForm.docNo}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, docNo: e.target.value }))} placeholder="เช่น 001" />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="form-label">เรื่อง</label>
                            <select className="input" value={electricalRequestForm.subject}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, subject: e.target.value }))}>
                              <option value="ซ่อมไฟฟ้าสาธารณะ">แจ้งซ่อมไฟฟ้าสาธารณะ</option>
                              <option value="เพิ่มจุดติดตั้งไฟฟ้าสาธารณะ">ขอเพิ่มจุดติดตั้งไฟฟ้าสาธารณะ</option>
                              <option value="ซ่อมระบบไฟฟ้าประปาหมู่บ้าน">แจ้งซ่อมระบบไฟฟ้าของประปาหมู่บ้าน</option>
                              <option value="อื่นๆ">อื่นๆ</option>
                            </select>
                          </div>
                          {electricalRequestForm.subject === 'ซ่อมระบบไฟฟ้าประปาหมู่บ้าน' && (
                            <div>
                              <label className="form-label">หมู่ที่</label>
                              <input className="input" value={electricalRequestForm.subjectMoo}
                                onChange={e => setElectricalRequestForm(f => ({ ...f, subjectMoo: e.target.value }))} placeholder="เช่น 5" />
                            </div>
                          )}
                          {electricalRequestForm.subject === 'อื่นๆ' && (
                            <div className="sm:col-span-3">
                              <label className="form-label">ระบุ</label>
                              <input className="input" value={electricalRequestForm.subjectOther}
                                onChange={e => setElectricalRequestForm(f => ({ ...f, subjectOther: e.target.value }))} placeholder="ระบุเรื่องที่ต้องการแจ้ง" />
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <div className="sm:col-span-2">
                            <label className="form-label">ชื่อผู้ยื่นคำร้อง</label>
                            <input className="input" value={electricalRequestForm.requesterName}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterName: e.target.value }))} placeholder="เช่น นายสมชาย ใจดี" />
                          </div>
                          <div>
                            <label className="form-label">บ้านเลขที่</label>
                            <input className="input" value={electricalRequestForm.requesterHouseNo}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterHouseNo: e.target.value }))} placeholder="เช่น 123/4" />
                          </div>
                          <div>
                            <label className="form-label">หมู่ที่</label>
                            <input className="input" value={electricalRequestForm.requesterMoo}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterMoo: e.target.value }))} placeholder="เช่น 5" />
                          </div>
                          <div>
                            <label className="form-label">ตำบล</label>
                            <input className="input" value={electricalRequestForm.requesterTambon}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterTambon: e.target.value }))} placeholder="เช่น แม่ใส" />
                          </div>
                          <div>
                            <label className="form-label">อำเภอ</label>
                            <input className="input" value={electricalRequestForm.requesterAmphoe}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterAmphoe: e.target.value }))} placeholder="เช่น เมืองพะเยา" />
                          </div>
                          <div>
                            <label className="form-label">จังหวัด</label>
                            <input className="input" value={electricalRequestForm.requesterProvince}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterProvince: e.target.value }))} placeholder="เช่น พะเยา" />
                          </div>
                          <div>
                            <label className="form-label">เบอร์โทรศัพท์</label>
                            <input className="input" value={electricalRequestForm.requesterPhone}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, requesterPhone: e.target.value }))} placeholder="เช่น 081-234-5678" />
                          </div>
                        </div>

                        <div>
                          <label className="form-label">เนื่องจาก</label>
                          <textarea className="input" rows={2} value={electricalRequestForm.reason}
                            onChange={e => setElectricalRequestForm(f => ({ ...f, reason: e.target.value }))} placeholder="เช่น ไฟฟ้าส่องสว่างสาธารณะดับ ไม่สามารถใช้งานได้" />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="form-label">จุดที่ ๑</label>
                            <input className="input" value={electricalRequestForm.point1}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, point1: e.target.value }))} placeholder="เช่น หน้าบ้านเลขที่ 12 หมู่ 5" />
                          </div>
                          <div>
                            <label className="form-label">จุดที่ ๒ <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                            <input className="input" value={electricalRequestForm.point2}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, point2: e.target.value }))} placeholder="เช่น ทางแยกกลางหมู่บ้าน" />
                          </div>
                          <div>
                            <label className="form-label">จุดที่ ๓ <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                            <input className="input" value={electricalRequestForm.point3}
                              onChange={e => setElectricalRequestForm(f => ({ ...f, point3: e.target.value }))} placeholder="เช่น ข้างศาลาเอนกประสงค์" />
                          </div>
                        </div>
                        <p className="text-[11px] text-gray-400">รายการวัสดุอุปกรณ์ที่นำไปใช้จะดึงจากตารางรายการวัสดุด้านล่างให้อัตโนมัติ — ไม่ต้องกรอกซ้ำ ส่วนลายเซ็น/ความเห็นผู้อำนวยการกองช่าง/ปลัดฯ/นายกฯ และผลการดำเนินการ จะเว้นว่างไว้ให้เซ็นด้วยมือหลังพิมพ์เหมือนเดิม</p>

                        <div>
                          <p className="text-[11px] font-semibold text-gray-500 mb-1">👀 ตัวอย่างแบบฟอร์มที่จะพิมพ์ (อัปเดตตามที่พิมพ์ด้านบน)</p>
                          <div className="bg-white border border-gray-200 rounded-lg p-4 text-[11px] leading-relaxed overflow-x-auto">
                            <ElectricalRequestDoc
                              request={electricalRequestForm}
                              dateLabel={thaiDateLong(entryForm.date)}
                              rows={entryForm.rows
                                .filter(r => r.itemId && Number(r.qty) > 0)
                                .map(row => {
                                  const item = items.find(i => i._id === row.itemId)
                                  return { itemName: item?.name || '', qty: Number(row.qty) || 0, unit: item?.unit || '' }
                                })}
                              signers={signers}
                              highlight
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto border border-gray-100 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500">
                        <th className="text-center p-2 w-8">#</th>
                        <th className="text-left p-2 min-w-[190px]">รายการวัสดุ</th>
                        <th className="text-right p-2 w-24">จำนวน</th>
                        {entryForm.type === 'รับ' && <th className="text-right p-2 w-28">ราคา/หน่วย</th>}
                        <th className="text-right p-2 w-28">จำนวนเงิน</th>
                        <th className="text-left p-2 min-w-[140px]">หมายเหตุ</th>
                        <th className="p-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {entryForm.rows.map((row, idx) => {
                        const rowItem = items.find(i => i._id === row.itemId)
                        const rowQty = Number(row.qty) || 0
                        const rowPrice = row.unitPrice !== '' ? (Number(row.unitPrice) || 0) : (rowItem?.unitPrice || 0)
                        const priceDiffers = entryForm.type === 'รับ' && rowItem && row.unitPrice !== '' && Number(row.unitPrice) !== rowItem.unitPrice
                        return (
                          <tr key={idx} className="align-middle">
                            <td className="p-2 border-b border-gray-50 text-center text-gray-400">{idx + 1}</td>
                            <td className="p-2 border-b border-gray-50">
                              <ItemCombobox
                                items={categoryItems}
                                value={row.itemId}
                                placeholder="พิมพ์เพื่อค้นหาวัสดุ..."
                                onSelect={picked => updateEntryRow(idx, { itemId: picked._id, unitPrice: picked ? String(picked.unitPrice ?? '') : '' })}
                              />
                            </td>
                            <td className="p-2 border-b border-gray-50">
                              <input type="number" min="0.01" step="0.01" className="input py-1.5 text-right" value={row.qty}
                                onChange={e => updateEntryRow(idx, { qty: e.target.value })} />
                            </td>
                            {entryForm.type === 'รับ' && (
                              <td className="p-2 border-b border-gray-50">
                                <input type="number" min="0" step="0.01" className="input py-1.5 text-right" value={row.unitPrice}
                                  onChange={e => updateEntryRow(idx, { unitPrice: e.target.value })}
                                  placeholder={rowItem ? String(rowItem.unitPrice ?? 0) : ''} />
                                {priceDiffers && <p className="text-[10px] text-amber-600 mt-0.5">⚠️ ต่างจากเดิม</p>}
                              </td>
                            )}
                            <td className="p-2 border-b border-gray-50 text-right text-gray-600 whitespace-nowrap">
                              {rowItem ? (rowQty * rowPrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                            </td>
                            <td className="p-2 border-b border-gray-50">
                              <input className="input py-1.5" value={row.note}
                                onChange={e => updateEntryRow(idx, { note: e.target.value })} />
                            </td>
                            <td className="p-2 border-b border-gray-50 text-center">
                              <button type="button" onClick={() => removeEntryRow(idx)} disabled={entryForm.rows.length === 1}
                                className="text-gray-300 hover:text-red-500 disabled:opacity-30 disabled:hover:text-gray-300 text-base leading-none">
                                ×
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                      <tr>
                        <td className="p-2 border-b border-gray-50" colSpan={entryForm.type === 'รับ' ? 7 : 6}>
                          <button type="button" onClick={addEntryRow} className="text-xs text-blue-600 hover:underline font-medium">
                            + เพิ่มรายการ
                          </button>
                        </td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr className="bg-gray-50 font-semibold text-gray-700">
                        <td className="p-2" colSpan={2}>รวมรายการ</td>
                        <td className="p-2 text-right">{entryRowTotals.qty.toLocaleString()}</td>
                        {entryForm.type === 'รับ' && <td className="p-2"></td>}
                        <td className="p-2 text-right">฿{entryRowTotals.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td className="p-2" colSpan={2}></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {entryError && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{entryError}</p>}
                {entrySuccess && <p className="text-xs text-green-600 bg-green-50 rounded-lg px-3 py-2">✅ {entrySuccess}</p>}

                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" disabled={entrySaving}
                    className={`w-full sm:w-auto px-6 py-2.5 rounded-lg text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                      entryForm.type === 'รับ' ? 'bg-green-600 hover:bg-green-700' : 'bg-amber-500 hover:bg-amber-600'
                    }`}>
                    {entrySaving ? 'กำลังบันทึก...' : entryForm.type === 'รับ' ? '📥 บันทึกรับเข้า' : '📤 บันทึกเบิกจ่าย'}
                  </button>
                  {entryForm.type === 'จ่าย' && lastWithdrawBatch && (
                    <button type="button"
                      onClick={() => { setWithdrawPrintSource('entry'); triggerPrint('withdraw') }}
                      className="text-xs px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors">
                      🖨️ พิมพ์ใบเบิกวัสดุ (รายการที่เพิ่งบันทึก)
                    </button>
                  )}
                  {entryForm.type === 'จ่าย' && lastElectricalRequest && (
                    <button type="button"
                      onClick={() => { setWithdrawPrintSource('entry'); triggerPrint('electricalRequest') }}
                      className="text-xs px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors">
                      🖨️ พิมพ์แบบคำร้องงานไฟฟ้า (รายการที่เพิ่งบันทึก)
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>

          {/* Recent entries of the same type — a narrow sidebar, not full width, so it
              doesn't compete with the form for space */}
          <div className="w-full lg:w-72 lg:flex-shrink-0 bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h2 className="text-xs font-bold text-gray-700">
                {entryForm.type === 'รับ' ? '🕐 รายการรับเข้าล่าสุด' : '🕐 รายการเบิกจ่ายล่าสุด'}
              </h2>
            </div>
            {entryRecent.length === 0 ? (
              <p className="text-center text-gray-400 text-xs py-8">ยังไม่มีรายการ</p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {entryRecent.map(t => (
                  <li key={t._id} className="px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-gray-700 truncate font-medium">{t.itemName}</p>
                      <span className={`font-semibold flex-shrink-0 ${t.type === 'รับ' ? 'text-green-600' : 'text-amber-600'}`}>
                        {t.type === 'รับ' ? '+' : '-'}{t.qty.toLocaleString()} {t.unit}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">{new Date(t.date).toLocaleDateString('th-TH')} · {t.party || 'ไม่ระบุ'} {t.docNo ? `· ${t.docNo}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: ทะเบียนวัสดุ ── */}
      {tab === 'registry' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-xs font-bold text-gray-700">📋 ทะเบียนวัสดุคงเหลือ</h2>
            <div className="flex gap-2">
              <button onClick={openAddItem} className="text-xs bg-slate-800 hover:bg-slate-900 text-white px-3 py-1.5 rounded-lg font-medium transition-colors">
                + เพิ่มวัสดุใหม่
              </button>
            </div>
          </div>
          <div className="p-3">
            <input
              className="input mb-3"
              placeholder="ค้นหาชื่อวัสดุ หรือรหัสวัสดุ..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />

            {loading ? (
              <p className="text-center text-gray-400 text-sm py-8">กำลังโหลด...</p>
            ) : filtered.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-8">ไม่พบข้อมูลวัสดุ</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500">
                      <th className="text-left p-2 border-b border-gray-100">รหัส</th>
                      <th className="text-left p-2 border-b border-gray-100">ชื่อวัสดุ</th>
                      <th className="text-center p-2 border-b border-gray-100">หน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">ราคา/หน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">คงเหลือ</th>
                      <th className="text-right p-2 border-b border-gray-100">มูลค่ารวม</th>
                      {isAdmin && <th className="text-center p-2 border-b border-gray-100">จัดการ</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(item => (
                      <tr key={item._id} className="hover:bg-slate-50">
                        <td className="p-2 border-b border-gray-50 text-gray-400">{item.code}</td>
                        <td className="p-2 border-b border-gray-50 font-medium text-gray-700">{item.name}</td>
                        <td className="p-2 border-b border-gray-50 text-center text-gray-500">{item.unit}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-500">{(item.unitPrice || 0).toLocaleString()}</td>
                        <td className={`p-2 border-b border-gray-50 text-right font-semibold ${item.balance <= 0 ? 'text-red-500' : 'text-gray-700'}`}>
                          {(item.balance || 0).toLocaleString()}
                        </td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-500">
                          {((item.balance || 0) * (item.unitPrice || 0)).toLocaleString()}
                        </td>
                        {isAdmin && (
                          <td className="p-2 border-b border-gray-50">
                            <div className="flex items-center justify-center gap-1">
                              <button onClick={() => setLedgerItem(item)}
                                className="text-[11px] px-2 py-1 rounded-md bg-slate-100 text-slate-600 hover:bg-slate-200 font-medium transition-colors">
                                📇 บัญชี
                              </button>
                              <button onClick={() => goEntry(item, 'รับ')}
                                className="text-[11px] px-2 py-1 rounded-md bg-green-50 text-green-600 hover:bg-green-100 font-medium transition-colors">
                                รับเข้า
                              </button>
                              <button onClick={() => goEntry(item, 'จ่าย')}
                                className="text-[11px] px-2 py-1 rounded-md bg-amber-50 text-amber-600 hover:bg-amber-100 font-medium transition-colors">
                                เบิกจ่าย
                              </button>
                              <button onClick={() => openEditItem(item)}
                                className="text-[11px] px-2 py-1 rounded-md bg-blue-50 text-blue-600 hover:bg-blue-100 font-medium transition-colors">
                                แก้ไข
                              </button>
                              <button onClick={() => handleDeleteItem(item)}
                                className="text-[11px] px-2 py-1 rounded-md bg-red-50 text-red-500 hover:bg-red-100 font-medium transition-colors">
                                ลบ
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: ประวัติรับ-จ่าย ── */}
      {tab === 'history' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-xs font-bold text-gray-700">🧾 ประวัติการรับ-จ่าย</h2>
            <select value={historyYear} onChange={e => setHistoryYear(Number(e.target.value))}
              className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 bg-white">
              {availableYears.map(y => <option key={y} value={y}>ปีงบประมาณ {y}</option>)}
            </select>
          </div>
          <div className="p-3">
            <div className="relative mb-3">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300 text-sm">🔍</span>
              <input type="text" value={historySearch} onChange={e => setHistorySearch(e.target.value)}
                placeholder="ค้นหารายการ / ผู้รับ-จ่าย / เลขที่เอกสาร..."
                className="input pl-9 py-2 text-xs" />
              {historySearch && (
                <button type="button" onClick={() => setHistorySearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-500 text-sm">
                  ✕
                </button>
              )}
            </div>
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <p className="text-xs text-gray-400">
                ✅ เลือกรายการ "จ่าย" เพื่อรวมเป็นใบเบิกวัสดุ — เลือกแล้ว {selectedWithdrawRows.length} รายการ
              </p>
              <div className="flex gap-2">
                {withdrawSelection.size > 0 && (
                  <button onClick={() => setWithdrawSelection(new Set())}
                    className="text-[11px] px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-red-400 hover:text-red-500 bg-white font-medium transition-colors">
                    ล้างการเลือก
                  </button>
                )}
                <button onClick={() => { setWithdrawPrintSource('history'); triggerPrint('withdraw') }} disabled={selectedWithdrawRows.length === 0}
                  className="text-[11px] px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors disabled:opacity-40 disabled:hover:border-gray-200 disabled:hover:text-gray-500">
                  🖨️ พิมพ์ใบเบิกวัสดุ
                </button>
              </div>
            </div>
            {historySearched.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-6">
                {historySearch ? `ไม่พบรายการที่ตรงกับ "${historySearch}"` : `ไม่มีรายการเคลื่อนไหวในปีงบประมาณ ${historyYear}`}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500">
                      <th className="text-center p-2 border-b border-gray-100"></th>
                      <th className="text-left p-2 border-b border-gray-100">วันที่</th>
                      <th className="text-center p-2 border-b border-gray-100">ประเภท</th>
                      <th className="text-left p-2 border-b border-gray-100">รายการ</th>
                      <th className="text-right p-2 border-b border-gray-100">จำนวน</th>
                      <th className="text-left p-2 border-b border-gray-100">รับจาก/จ่ายให้</th>
                      <th className="text-left p-2 border-b border-gray-100">เลขที่เอกสาร</th>
                      {isAdmin && <th className="text-center p-2 border-b border-gray-100"></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {historySearched.map(t => (
                      <tr key={t._id} className="hover:bg-slate-50">
                        <td className="p-2 border-b border-gray-50 text-center">
                          {t.type === 'จ่าย' && (
                            <input type="checkbox" checked={withdrawSelection.has(t._id)}
                              onChange={() => toggleWithdrawSelect(t._id)} />
                          )}
                        </td>
                        <td className="p-2 border-b border-gray-50 text-gray-500 whitespace-nowrap">
                          {new Date(t.date).toLocaleDateString('th-TH')}
                        </td>
                        <td className="p-2 border-b border-gray-50 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${t.type === 'รับ' ? 'bg-green-50 text-green-600' : 'bg-amber-50 text-amber-600'}`}>
                            {t.type}
                          </span>
                        </td>
                        <td className="p-2 border-b border-gray-50 text-gray-700">{t.itemName}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-600">{t.qty.toLocaleString()} {t.unit}</td>
                        <td className="p-2 border-b border-gray-50 text-gray-500">{t.party || '-'}</td>
                        <td className="p-2 border-b border-gray-50 text-gray-500">{t.docNo || '-'}</td>
                        {isAdmin && (
                          <td className="p-2 border-b border-gray-50 text-center whitespace-nowrap">
                            <button onClick={() => openEditTxn(t)}
                              className="text-[11px] px-2 py-1 rounded-md bg-blue-50 text-blue-500 hover:bg-blue-100 font-medium transition-colors mr-1">
                              แก้ไข
                            </button>
                            <button onClick={() => handleDeleteTxn(t)}
                              className="text-[11px] px-2 py-1 rounded-md bg-red-50 text-red-500 hover:bg-red-100 font-medium transition-colors">
                              ยกเลิก
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: สรุปคงเหลือประจำปี ── */}
      {tab === 'summary' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-xs font-bold text-gray-700">📈 รายงานวัสดุคงเหลือ</h2>
            <select value={summaryYear} onChange={e => setSummaryYear(Number(e.target.value))}
              className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 bg-white">
              {availableYears.map(y => <option key={y} value={y}>ปีงบประมาณ {y}</option>)}
            </select>
          </div>
          <div className="p-3">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs text-gray-400">
                ณ วันที่ 30 กันยายน {summaryYear} · {deptOf(activeCategory)} · {activeCategory}
              </p>
              <div className="flex gap-2">
                <button onClick={() => triggerPrint('report')}
                  className="text-[11px] px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors">
                  🖨️ พิมพ์รายงาน
                </button>
                <button onClick={handleExportExcel} disabled={yearSummaryRows.length === 0}
                  className="text-[11px] px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  📊 ดาวน์โหลด Excel
                </button>
                <button onClick={openSignerModal}
                  className="text-[11px] px-3 py-1.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary hover:text-primary bg-white font-medium transition-colors">
                  ✏️ แก้ไขชื่อผู้ลงนาม
                </button>
              </div>
            </div>
            {yearSummaryRows.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-8">ไม่มีวัสดุในปีงบประมาณ {summaryYear}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500">
                      <th className="text-left p-2 border-b border-gray-100">รหัส</th>
                      <th className="text-left p-2 border-b border-gray-100">รายการ</th>
                      <th className="text-center p-2 border-b border-gray-100">หน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">ยกมา</th>
                      <th className="text-right p-2 border-b border-gray-100">รับ</th>
                      <th className="text-right p-2 border-b border-gray-100">จ่าย</th>
                      <th className="text-right p-2 border-b border-gray-100">คงเหลือ</th>
                      <th className="text-right p-2 border-b border-gray-100">ราคา/หน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">จำนวนเงิน</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearSummaryRows.map(r => (
                      <tr key={r.item._id} className="hover:bg-slate-50">
                        <td className="p-2 border-b border-gray-50 text-gray-400">{r.item.code}</td>
                        <td className="p-2 border-b border-gray-50 font-medium text-gray-700">{r.item.name}</td>
                        <td className="p-2 border-b border-gray-50 text-center text-gray-500">{r.item.unit}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-500">{r.opening.toLocaleString()}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-green-600">{r.received.toLocaleString()}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-amber-600">{r.withdrawn.toLocaleString()}</td>
                        <td className={`p-2 border-b border-gray-50 text-right font-semibold ${r.closing <= 0 ? 'text-red-500' : 'text-gray-700'}`}>
                          {r.closing.toLocaleString()}
                        </td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-500">{(r.item.unitPrice || 0).toLocaleString()}</td>
                        <td className="p-2 border-b border-gray-50 text-right text-gray-500">
                          {(r.closing * (r.item.unitPrice || 0)).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-gray-50 font-semibold text-gray-700">
                      <td className="p-2" colSpan={8}>รวม</td>
                      <td className="p-2 text-right">฿{yearTotals.value.toLocaleString()}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Print-only: รายงานวัสดุคงเหลือ (with signature slots) ── */}
      {printMode === 'report' && (
      <div className="print-only p-6 text-black text-xs">
        <h1 className="text-center text-lg font-bold mb-1">รายงานวัสดุคงเหลือ</h1>
        <p className="text-center mb-1">ณ วันที่ 30 กันยายน {summaryYear}</p>
        <p className="text-center mb-3">{deptOf(activeCategory)} · {activeCategory}</p>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className="border border-black p-1">ลำดับ</th>
              <th className="border border-black p-1">รายการ</th>
              <th className="border border-black p-1">ปริมาณ</th>
              <th className="border border-black p-1">หน่วยนับ</th>
              <th className="border border-black p-1">ราคาต่อหน่วย<br />(บาท)</th>
              <th className="border border-black p-1">จำนวนเงิน<br />(บาท)</th>
              <th className="border border-black p-1">หมายเหตุ</th>
            </tr>
          </thead>
          <tbody>
            {yearSummaryRows.map((r, idx) => (
              <tr key={r.item._id}>
                <td className="border border-black p-1 text-center">{idx + 1}</td>
                <td className="border border-black p-1">{r.item.name}</td>
                <td className="border border-black p-1 text-right">{r.closing ? money2(r.closing) : '-'}</td>
                <td className="border border-black p-1 text-center">{r.item.unit}</td>
                <td className="border border-black p-1 text-right">{money2(r.item.unitPrice)}</td>
                <td className="border border-black p-1 text-right">{r.closing ? money2(r.closing * (r.item.unitPrice || 0)) : '-'}</td>
                <td className="border border-black p-1"></td>
              </tr>
            ))}
            {/* A regular tbody row (not tfoot) so it prints once, wherever the table ends,
                instead of repeating on every page — tfoot repeats per printed page by spec. */}
            <tr>
              <td className="border border-black p-1 text-center font-semibold" colSpan={5}>รวมรายการ</td>
              <td className="border border-black p-1 text-right font-semibold">{money2(yearTotals.value)}</td>
              <td className="border border-black p-1"></td>
            </tr>
          </tbody>
        </table>

        <div className="flex justify-around mt-12 text-center">
          {signers.map((s, i) => (
            <div key={i}>
              <p>ลงชื่อ ....................................................... ผู้จัดทำ</p>
              <p className="mt-1">( {s.name} )</p>
              <p>ตำแหน่ง {s.position}</p>
            </div>
          ))}
        </div>
      </div>
      )}

      {/* ── Print-only: ใบเบิกวัสดุ (withdraw slip, built from selected history rows) ── */}
      {printMode === 'withdraw' && (
      <div className="print-only p-6 text-black text-xs">
        <h1 className="text-center text-lg font-bold mb-3">ใบเบิกวัสดุ</h1>
        <p className="mb-1">วันที่ {withdrawPrintDateLabel}</p>
        <p className="mb-1">
          ข้าพเจ้า {signers[0].name} ตำแหน่ง {signers[0].position}
        </p>
        <p className="mb-1">ขอเบิกวัสดุ ประเภท {activeCategory} เพื่อใช้ในงาน {withdrawPrintPurpose || '.....................................'}</p>
        <p className="mb-3">ดังรายการต่อไปนี้</p>

        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className="border border-black p-1 w-12">ลำดับ</th>
              <th className="border border-black p-1">รายการ</th>
              <th className="border border-black p-1 w-32">จำนวนที่เบิก</th>
            </tr>
          </thead>
          <tbody>
            {withdrawPrintRows.map((t, idx) => (
              <tr key={t._id ?? idx}>
                <td className="border border-black p-1 text-center">{idx + 1}</td>
                <td className="border border-black p-1">{t.itemName}</td>
                <td className="border border-black p-1 text-center">{t.qty.toLocaleString()} {t.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-around mt-12 text-center">
          <div>
            <p>ลงชื่อ ....................................................... ผู้เบิก</p>
            <p className="mt-1">( {signers[0].name} )</p>
            <p>ตำแหน่ง {signers[0].position}</p>
          </div>
          <div>
            <p>ลงชื่อ ....................................................... ผู้จ่าย</p>
            <p className="mt-1">( {signers[1].name} )</p>
            <p>ตำแหน่ง {signers[1].position}</p>
          </div>
        </div>
      </div>
      )}

      {/* ── Print-only: แบบคำร้องงานไฟฟ้า (ไฟฟ้า category only — material list shared with the ใบเบิกวัสดุ above, entered once) ── */}
      {printMode === 'electricalRequest' && lastElectricalRequest && (
      <div className="print-only p-6 text-black text-[11px] leading-relaxed">
        <ElectricalRequestDoc request={lastElectricalRequest} dateLabel={electricalRequestDateLabel} rows={withdrawPrintRows} signers={signers} />
      </div>
      )}

        </div>
      </div>

      {/* ── Add/edit item modal ── */}
      {itemModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setItemModal(false) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{editingItemId ? '✏️ แก้ไขวัสดุ' : '➕ เพิ่มวัสดุใหม่'}</h3>
              <button onClick={() => setItemModal(false)} className="text-white/70 hover:text-white text-lg">×</button>
            </div>
            <form onSubmit={handleSaveItem} className="p-4 space-y-3">
              <div>
                <label className="form-label">รหัสวัสดุ</label>
                <input type="number" className="input" required value={itemForm.code}
                  onChange={e => setItemForm({ ...itemForm, code: e.target.value })} />
              </div>
              <div>
                <label className="form-label">ประเภทวัสดุ</label>
                <select className="input" value={itemForm.category}
                  onChange={e => setItemForm({ ...itemForm, category: e.target.value })}>
                  {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="form-label">ชื่อวัสดุ</label>
                <input className="input" required value={itemForm.name}
                  onChange={e => setItemForm({ ...itemForm, name: e.target.value })} placeholder="เช่น หลอด LED T8 18W" />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="form-label">หน่วยนับ</label>
                  <input className="input" value={itemForm.unit}
                    onChange={e => setItemForm({ ...itemForm, unit: e.target.value })} placeholder="อัน / ชุด / ตัว" />
                </div>
                <div className="flex-1">
                  <label className="form-label">ราคา/หน่วย (฿)</label>
                  <input type="number" min="0" step="0.01" className="input" value={itemForm.unitPrice}
                    onChange={e => setItemForm({ ...itemForm, unitPrice: e.target.value })} />
                </div>
              </div>
              {editingItemId ? (
                <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-500">
                  จำนวนคงเหลือ: <span className="font-semibold text-gray-700">{(itemForm.balance || 0).toLocaleString()}</span> — ปรับผ่านรายการ "รับเข้า" / "เบิกจ่าย" เท่านั้น
                </div>
              ) : (
                <div>
                  <label className="form-label">จำนวนคงเหลือเริ่มต้น</label>
                  <input type="number" min="0" step="0.01" className="input" value={itemForm.balance}
                    onChange={e => setItemForm({ ...itemForm, balance: e.target.value })} />
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setItemModal(false)} className="flex-1 btn-ghost">ยกเลิก</button>
                <button type="submit" disabled={itemSaving} className="flex-1 btn-primary disabled:opacity-50">
                  {itemSaving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Item ledger modal (บัญชีวัสดุ — full in/out history for one item) ── */}
      {ledgerItem && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setLedgerItem(null) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between flex-shrink-0">
              <h3 className="text-sm font-semibold">📇 บัญชีวัสดุ — {ledgerItem.name}</h3>
              <div className="flex items-center gap-3">
                <button onClick={() => triggerPrint('ledger')} className="text-white/80 hover:text-white text-xs font-medium">🖨️ พิมพ์</button>
                <button onClick={() => setLedgerItem(null)} className="text-white/70 hover:text-white text-lg">×</button>
              </div>
            </div>
            <div className="p-4 overflow-y-auto">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-600 mb-3 bg-gray-50 rounded-lg p-3">
                <p>รหัสวัสดุ : <span className="font-semibold text-gray-800">{ledgerItem.code}</span></p>
                <p>ประเภทวัสดุ : <span className="font-semibold text-gray-800">{categoryOf(ledgerItem)}</span></p>
                <p>ชื่อวัสดุ : <span className="font-semibold text-gray-800">{ledgerItem.name}</span></p>
                <p>หน่วยนับ : <span className="font-semibold text-gray-800">{ledgerItem.unit}</span></p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500">
                      <th className="text-left p-2 border-b border-gray-100">วันที่</th>
                      <th className="text-center p-2 border-b border-gray-100">รับ/จ่าย</th>
                      <th className="text-left p-2 border-b border-gray-100">รับจาก/จ่ายให้</th>
                      <th className="text-left p-2 border-b border-gray-100">เลขที่เอกสาร</th>
                      <th className="text-right p-2 border-b border-gray-100">จำนวน</th>
                      <th className="text-center p-2 border-b border-gray-100">หน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">ราคาต่อหน่วย</th>
                      <th className="text-right p-2 border-b border-gray-100">รวมเงิน</th>
                      <th className="text-right p-2 border-b border-gray-100">คงเหลือ</th>
                    </tr>
                  </thead>
                    <tbody>
                      <tr className="bg-blue-50/50">
                        <td className="p-2 text-gray-500" colSpan={8}>
                          <div className="flex items-center gap-2">
                            <span>ยกมา</span>
                            {isAdmin && !editingOpeningBalance && (
                              <button onClick={openEditOpeningBalance}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 hover:bg-slate-200 font-medium transition-colors">
                                ✏️ แก้ไข
                              </button>
                            )}
                            {editingOpeningBalance && (
                              <div className="flex items-center gap-1.5">
                                <input type="number" step="0.01" autoFocus
                                  className="input !py-1 !px-2 text-xs w-24"
                                  value={openingBalanceInput}
                                  onChange={e => setOpeningBalanceInput(e.target.value)}
                                  onKeyDown={e => { if (e.key === 'Enter') handleSaveOpeningBalance() }} />
                                <button onClick={handleSaveOpeningBalance} disabled={openingBalanceSaving}
                                  className="text-[10px] px-2 py-1 rounded-md bg-emerald-500 text-white hover:bg-emerald-600 font-medium transition-colors disabled:opacity-50">
                                  {openingBalanceSaving ? '...' : 'บันทึก'}
                                </button>
                                <button onClick={() => setEditingOpeningBalance(false)} disabled={openingBalanceSaving}
                                  className="text-[10px] px-2 py-1 rounded-md bg-gray-100 text-gray-500 hover:bg-gray-200 font-medium transition-colors">
                                  ยกเลิก
                                </button>
                                {openingBalanceError && <span className="text-red-500 text-[10px]">{openingBalanceError}</span>}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="p-2 text-right font-semibold text-gray-700">{ledgerOpeningBalance.toLocaleString()}</td>
                      </tr>
                      {ledgerTxns.length === 0 ? (
                        <tr>
                          <td className="p-2 text-center text-gray-400 py-8" colSpan={9}>ยังไม่มีประวัติรับ-จ่ายของวัสดุนี้</td>
                        </tr>
                      ) : ledgerTxns.map(t => (
                        <tr key={t._id} className="hover:bg-slate-50">
                          <td className="p-2 border-b border-gray-50 text-gray-500 whitespace-nowrap">{new Date(t.date).toLocaleDateString('th-TH')}</td>
                          <td className="p-2 border-b border-gray-50 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${t.type === 'รับ' ? 'bg-green-50 text-green-600' : 'bg-amber-50 text-amber-600'}`}>{t.type}</span>
                          </td>
                          <td className="p-2 border-b border-gray-50 text-gray-500">{t.party || '-'}</td>
                          <td className="p-2 border-b border-gray-50 text-gray-500">{t.docNo || '-'}</td>
                          <td className="p-2 border-b border-gray-50 text-right text-gray-600">{t.qty.toLocaleString()}</td>
                          <td className="p-2 border-b border-gray-50 text-center text-gray-500">{t.unit}</td>
                          <td className="p-2 border-b border-gray-50 text-right text-gray-500">{money2(t.unitPrice)}</td>
                          <td className="p-2 border-b border-gray-50 text-right text-gray-500">{money2(t.amount ?? t.qty * (t.unitPrice || 0))}</td>
                          <td className="p-2 border-b border-gray-50 text-right font-semibold text-gray-700">{t.balanceAfter.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-gray-50 font-semibold text-gray-700">
                        <td className="p-2" colSpan={8}>คงเหลือปัจจุบัน</td>
                        <td className="p-2 text-right">{(ledgerItem.balance || 0).toLocaleString()}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Print-only: บัญชีวัสดุ (item ledger) ── */}
      {printMode === 'ledger' && ledgerItem && (
      <div className="print-only p-6 text-black text-xs">
        <h1 className="text-center text-lg font-bold mb-3">บัญชีวัสดุ</h1>
        <div className="flex justify-between mb-1">
          <p>ประเภทวัสดุ : {categoryOf(ledgerItem)}</p>
          <p>รหัสวัสดุ : {ledgerItem.code}</p>
        </div>
        <div className="flex justify-between mb-3">
          <p>ชื่อวัสดุ : {ledgerItem.name}</p>
          <p>หน่วยนับ : {ledgerItem.unit}</p>
        </div>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className="border border-black p-1">วันที่</th>
              <th className="border border-black p-1">รับ/จ่าย</th>
              <th className="border border-black p-1">รับจาก/จ่ายให้</th>
              <th className="border border-black p-1">เลขที่เอกสาร</th>
              <th className="border border-black p-1">ชื่อวัสดุ</th>
              <th className="border border-black p-1">จำนวน</th>
              <th className="border border-black p-1">หน่วย</th>
              <th className="border border-black p-1">ราคาต่อหน่วย</th>
              <th className="border border-black p-1">รวมเงิน</th>
              <th className="border border-black p-1">คงเหลือ</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black p-1 text-center" colSpan={9}>ยกมา</td>
              <td className="border border-black p-1 text-right font-semibold">{ledgerOpeningBalance.toLocaleString()}</td>
            </tr>
            {ledgerTxns.map(t => (
              <tr key={t._id}>
                <td className="border border-black p-1 text-center">{thaiDateShort(t.date)}</td>
                <td className="border border-black p-1 text-center">{t.type}</td>
                <td className="border border-black p-1">{t.party || '-'}</td>
                <td className="border border-black p-1">{t.docNo || '-'}</td>
                <td className="border border-black p-1">{t.itemName}</td>
                <td className="border border-black p-1 text-right">{t.qty.toLocaleString()}</td>
                <td className="border border-black p-1 text-center">{t.unit}</td>
                <td className="border border-black p-1 text-right">{money2(t.unitPrice)}</td>
                <td className="border border-black p-1 text-right">{money2(t.amount ?? t.qty * (t.unitPrice || 0))}</td>
                <td className="border border-black p-1 text-right">{t.balanceAfter.toLocaleString()}</td>
              </tr>
            ))}
            {/* A regular tbody row (not tfoot) so it prints once, wherever the table ends,
                instead of repeating on every page — tfoot repeats per printed page by spec. */}
            <tr>
              <td className="border border-black p-1 text-center" colSpan={9}>-</td>
              <td className="border border-black p-1 text-right font-semibold">{(ledgerItem.balance || 0).toLocaleString()}</td>
            </tr>
          </tbody>
        </table>
      </div>
      )}

      {/* ── Edit transaction modal ── */}
      {editingTxn && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setEditingTxn(null) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">✏️ แก้ไขรายการ — {editingTxn.itemName}</h3>
              <button onClick={() => setEditingTxn(null)} className="text-white/70 hover:text-white text-lg">×</button>
            </div>
            <form onSubmit={handleSaveEditTxn} className="p-4 space-y-3">
              {editTxnError && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">{editTxnError}</p>}
              <div className="flex gap-1.5">
                {[{ v: 'รับ', l: 'รับเข้า' }, { v: 'จ่าย', l: 'เบิกจ่าย' }].map(({ v, l }) => (
                  <button key={v} type="button" onClick={() => setEditTxnForm(f => ({ ...f, type: v }))}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors ${
                      editTxnForm.type === v
                        ? (v === 'รับ' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white')
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}>
                    {l}
                  </button>
                ))}
              </div>
              <div>
                <label className="form-label">วันที่</label>
                <ThaiDateInput value={editTxnForm.date}
                  onChange={d => setEditTxnForm(f => ({ ...f, date: d }))} />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="form-label">จำนวน</label>
                  <input type="number" min="0.01" step="0.01" className="input" value={editTxnForm.qty}
                    onChange={e => setEditTxnForm(f => ({ ...f, qty: e.target.value }))} />
                </div>
                {editTxnForm.type === 'รับ' && (
                  <div className="flex-1">
                    <label className="form-label">ราคา/หน่วย</label>
                    <input type="number" min="0" step="0.01" className="input" value={editTxnForm.unitPrice}
                      onChange={e => setEditTxnForm(f => ({ ...f, unitPrice: e.target.value }))} />
                  </div>
                )}
              </div>
              <div>
                <label className="form-label">{editTxnForm.type === 'รับ' ? 'รับจาก' : 'จ่ายให้ / ผู้เบิก'}</label>
                <input className="input" value={editTxnForm.party}
                  onChange={e => setEditTxnForm(f => ({ ...f, party: e.target.value }))} />
              </div>
              <div>
                <label className="form-label">เลขที่เอกสาร <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                <input className="input" value={editTxnForm.docNo}
                  onChange={e => setEditTxnForm(f => ({ ...f, docNo: e.target.value }))} />
              </div>
              <div>
                <label className="form-label">หมายเหตุ <span className="text-gray-400 font-normal">(ไม่บังคับ)</span></label>
                <input className="input" value={editTxnForm.note}
                  onChange={e => setEditTxnForm(f => ({ ...f, note: e.target.value }))} />
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setEditingTxn(null)} className="flex-1 btn-ghost">ยกเลิก</button>
                <button type="submit" disabled={editTxnSaving} className="flex-1 btn-primary disabled:opacity-50">
                  {editTxnSaving ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit report signers modal ── */}
      {signerModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setSignerModal(false) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">✏️ แก้ไขชื่อผู้ลงนาม — {CATEGORIES.find(c => c.key === activeCategory)?.icon} {CATEGORIES.find(c => c.key === activeCategory)?.label}</h3>
              <button onClick={() => setSignerModal(false)} className="text-white/70 hover:text-white text-lg">×</button>
            </div>
            <form onSubmit={handleSaveSigners} className="p-4 space-y-4">
              <p className="text-xs text-gray-400">
                ชื่อ-ตำแหน่งผู้ลงนามที่แสดงบนรายงานวัสดุคงเหลือและใบเบิกวัสดุที่พิมพ์ (เฉพาะประเภท {activeCategory})
              </p>
              {signerForm.map((s, idx) => (
                <div key={idx} className="space-y-2 border border-gray-100 rounded-lg p-3">
                  <p className="text-[11px] font-semibold text-gray-500">
                    {idx === 0 ? 'ผู้ลงนามที่ 1 (ผู้จัดทำ / ผู้เบิก)' : 'ผู้ลงนามที่ 2 (ผู้จัดทำ / ผู้จ่าย)'}
                  </p>
                  <div>
                    <label className="form-label">ชื่อ-สกุล</label>
                    <input className="input" required value={s.name}
                      onChange={e => updateSignerField(idx, 'name', e.target.value)} />
                  </div>
                  <div>
                    <label className="form-label">ตำแหน่ง</label>
                    <input className="input" required value={s.position}
                      onChange={e => updateSignerField(idx, 'position', e.target.value)} />
                  </div>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setSignerModal(false)} className="flex-1 btn-ghost">ยกเลิก</button>
                <button type="submit" disabled={signerSaving} className="flex-1 btn-primary disabled:opacity-50">
                  {signerSaving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Confirm modal ── */}
      {confirmState && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget && !confirmBusy) setConfirmState(null) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center text-2xl mb-3">🗑️</div>
              <h3 className="text-sm font-bold text-gray-800">{confirmState.title}</h3>
              <p className="text-xs text-gray-500 mt-2 leading-relaxed">{confirmState.message}</p>
            </div>
            <div className="flex gap-2 p-4 pt-3">
              <button type="button" onClick={() => setConfirmState(null)} disabled={confirmBusy} className="flex-1 btn-ghost disabled:opacity-50">
                ยกเลิก
              </button>
              <button type="button" onClick={runConfirm} disabled={confirmBusy} className="flex-1 btn-danger disabled:opacity-50">
                {confirmBusy ? 'กำลังดำเนินการ...' : confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
