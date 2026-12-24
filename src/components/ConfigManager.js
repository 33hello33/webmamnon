import React, { useState, useEffect } from 'react';
import { supabase, insertLog, SUPABASE_SCHEMA } from '../supabase';
import { uploadToR2 } from '../utils/cloudflareR2';
import { createPortal } from 'react-dom';
import { useConfig } from '../ConfigContext';
import { DEFAULT_CONSECUTIVE_REFUND_CONFIG, normalizeConsecutiveRefundConfig } from '../utils/consecutiveLeaveRefund';
import HolidayManager from './HolidayManager';
import {
  Save,
  Upload,
  Globe,
  Building2,
  Wallet,
  ListChecks,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  DollarSign,
  Cloud,
  ExternalLink,
  FileJson,
  RefreshCw,
  Key,
  Plus,
  LayoutDashboard,
  MessageSquare,
  BarChart3,
  Briefcase,
  Users,
  CalendarDays,
  FileCheck2,
  QrCode
} from 'lucide-react';
import { formatQRTransferContent } from '../utils/qrHelper';
import { getMatBaoInvoiceDefaults, saveMatBaoInvoiceDefaults } from '../utils/matbaoService';
import './ConfigManager.css';

const formatCurrency = (val) => {
  if (!val && val !== 0) return '';
  return val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

const ROLES = ['Quản lý', 'Nhân viên VP', 'Nhân viên'];
const OVERVIEW_REPORT_TIME_MODES = [
  { value: 'custom', label: 'Tùy chỉnh thời gian' },
  { value: 'today', label: 'Chỉ coi hôm nay' }
];
const TAB_OPTIONS = [
  {
    id: 'overview',
    label: 'Tổng quan',
    subTabs: [
      { id: 'baocaotaichinh', label: 'Báo cáo tài chính tổng hợp', timeMode: true },
      { id: 'thongkevi', label: 'Thống Kê Chi Tiết Ví', timeMode: true }
    ]
  },
  {
    id: 'finances',
    label: 'Quản lý thu chi',
    subTabs: [
      { id: 'hoadon', label: 'QL phiếu thu HP' },
      { id: 'doanhthudukien', label: 'Doanh thu dự kiến' },
      { id: 'phieuchi', label: 'QL phiếu thu/chi' },
      { id: 'phieuluong', label: 'QL phiếu lương' },
      { id: 'nhapkho', label: 'QL Nhập kho' },
      { id: 'billhang', label: 'QL bill hàng' }
    ]
  },
  { id: 'student_list', label: 'Học sinh' },
  {
    id: 'students',
    label: 'Quản lý lớp học',
    subTabs: [
      { id: 'classes', label: 'Lớp' },
      { id: 'attendance_today', label: 'Danh sách đi học' },
      { id: 'attendance', label: 'Điểm danh' },
      { id: 'leave_list', label: 'Danh sách nghỉ' },
      { id: 'ngoaikhoa_reg', label: 'Đăng ký ngoại khóa' }
    ]
  },
  { id: 'invoices', label: 'Thu học phí' },
  {
    id: 'sales',
    label: 'Bán hàng',
    subTabs: [
      { id: 'pos', label: 'Bán hàng' },
      { id: 'products', label: 'Quản lý kho hàng' }
    ]
  },
  { id: 'debts', label: 'Quản lý nợ' },
  { id: 'chat', label: 'Phụ huynh' },
  {
    id: 'employees',
    label: 'Nhân viên',
    subTabs: [
      { id: 'employee_list', label: 'Danh sách nhân viên' },
      { id: 'timesheet', label: 'Tính lương' }
    ]
  },
  { id: 'tasks', label: 'Công việc' },
  { id: 'statistics', label: 'Thống kê' },
  { id: 'config', label: 'Cấu hình' },
  { id: 'export_excel', label: 'Xuất Excel (Quyền)' }
];

const getRoleSubTabs = (rolePerm, tabOpt) => {
  if (!tabOpt?.subTabs) return [];
  if (rolePerm?.full) return tabOpt.subTabs.map(s => s.id);
  const savedSubTabs = rolePerm?.subTabs?.[tabOpt.id];
  if (Array.isArray(savedSubTabs)) return savedSubTabs;

  const tabs = rolePerm?.tabs || [];
  if (tabOpt.id === 'overview') {
    return [];
  }
  if (tabOpt.id === 'employees') {
    if (tabs.includes('employees')) return tabOpt.subTabs.map(s => s.id);
    if (tabs.includes('timesheet')) return ['timesheet'];
    return [];
  }
  return tabs.includes(tabOpt.id) ? tabOpt.subTabs.map(s => s.id) : [];
};

const getOverviewReportTimeMode = (rolePerm, reportId) => {
  if (rolePerm?.full) return 'custom';
  return rolePerm?.overviewReportModes?.[reportId] === 'custom' ? 'custom' : 'today';
};

const TruTienAnModal = ({ isOpen, onClose, initialData, onSave }) => {
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (isOpen) {
      let dataObj = initialData;
      if (typeof dataObj === 'string' && dataObj.trim().startsWith('{')) {
        try {
          dataObj = JSON.parse(dataObj);
        } catch (e) {
          dataObj = {};
        }
      }
      if (!dataObj || typeof dataObj !== 'object') {
        dataObj = {};
      }
      const list = Object.entries(dataObj).map(([k, v], idx) => ({
        id: `tta_${idx}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        amount: k,
        truNghi: v?.tru_nghi !== undefined ? String(v.tru_nghi) : '0'
      }));
      setItems(list);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleUpdateItem = (id, field, value) => {
    setItems(prev => prev.map(item => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const handleAddItem = () => {
    setItems(prev => [
      ...prev,
      {
        id: `tta_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        amount: '',
        truNghi: ''
      }
    ]);
  };

  const handleRemoveItem = (id) => {
    setItems(prev => prev.filter(item => item.id !== id));
  };

  const handleClose = () => {
    const resultObj = {};
    items.forEach(item => {
      const cleanAmt = String(item.amount).replace(/\D/g, '');
      const amt = parseInt(cleanAmt, 10);
      const cleanTru = String(item.truNghi).replace(/\D/g, '');
      const tru = parseInt(cleanTru, 10) || 0;
      if (cleanAmt !== '' && Number.isFinite(amt)) {
        resultObj[String(amt)] = { tru_nghi: tru };
      }
    });
    onSave(resultObj);
    onClose();
  };

  return createPortal(
    <div className="config-modal-overlay" onClick={handleClose}>
      <div className="config-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cấu hình mức trừ tiền ăn</h3>
          <button type="button" className="btn-close" onClick={handleClose}>×</button>
        </div>
        <div className="modal-body">
          <p className="hint" style={{ marginBottom: '1rem', color: 'black' }}>
            Thiết lập số tiền hoàn trả (trừ) mỗi ngày nghỉ có phép dựa trên mức học phí tháng.
            Ví dụ: Nếu tiền ăn là 650,000đ thì trừ 20,000đ/ngày.
          </p>
          <div className="tier-list">
            <div className="tier-header">
              <span>Mức tiền ăn (VNĐ)</span>
              <span>Tiền trừ/ngày (VNĐ)</span>
              <span></span>
            </div>
            {items.map(item => (
              <div key={item.id} className="tier-item">
                <input
                  type="text"
                  value={formatCurrency(item.amount)}
                  onChange={(e) => handleUpdateItem(item.id, 'amount', e.target.value.replace(/,/g, '').replace(/\D/g, ''))}
                  placeholder="VD: 650000"
                />
                <input
                  type="text"
                  value={formatCurrency(item.truNghi)}
                  onChange={(e) => handleUpdateItem(item.id, 'truNghi', e.target.value.replace(/,/g, '').replace(/\D/g, ''))}
                  placeholder="VD: 20000"
                />
                <button type="button" className="btn-remove-tier" onClick={() => handleRemoveItem(item.id)}>×</button>
              </div>
            ))}
            <button type="button" className="btn-add-tier" onClick={handleAddItem}>
              <Plus size={16} /> Thêm mức mới
            </button>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-confirm" onClick={handleClose}>Xong</button>
        </div>
      </div>
    </div>,
    document.body
  );
};

const NghiLienTiepModal = ({ isOpen, onClose, initialData, onSave }) => {
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (isOpen) {
      const dataObj = normalizeConsecutiveRefundConfig(initialData);
      const list = Object.entries(dataObj).map(([k, v], idx) => ({
        id: `nlt_${idx}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        days: k,
        percent: v?.phantramgiam !== undefined ? String(v.phantramgiam) : '0'
      }));
      setItems(list);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleUpdateItem = (id, field, value) => {
    setItems(prev => prev.map(item => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const handleAddItem = () => {
    setItems(prev => {
      const existingDays = prev
        .map(i => parseInt(String(i.days).replace(/\D/g, ''), 10))
        .filter(d => Number.isFinite(d) && d > 0)
        .sort((a, b) => a - b);
      let nextDay = existingDays.length > 0 ? existingDays[existingDays.length - 1] + 1 : 6;
      return [
        ...prev,
        {
          id: `nlt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          days: String(nextDay),
          percent: '0'
        }
      ];
    });
  };

  const handleRemoveItem = (id) => {
    setItems(prev => prev.filter(item => item.id !== id));
  };

  const handleClose = () => {
    const resultObj = {};
    items.forEach(item => {
      const cleanDays = String(item.days).replace(/\D/g, '');
      const days = parseInt(cleanDays, 10);
      const cleanPercent = String(item.percent).replace(/\D/g, '');
      const percent = Math.max(0, Math.min(100, parseInt(cleanPercent, 10) || 0));
      if (cleanDays !== '' && Number.isFinite(days) && days > 0) {
        resultObj[String(days)] = { phantramgiam: percent };
      }
    });
    const finalConfig = Object.keys(resultObj).length > 0 ? resultObj : DEFAULT_CONSECUTIVE_REFUND_CONFIG;
    onSave(normalizeConsecutiveRefundConfig(finalConfig));
    onClose();
  };

  return createPortal(
    <div className="config-modal-overlay" onClick={handleClose}>
      <div className="config-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cấu hình hoàn học phí liên tiếp</h3>
          <button type="button" className="btn-close" onClick={handleClose}>×</button>
        </div>
        <div className="modal-body">
          <p className="hint" style={{ marginBottom: '1rem', color: 'black' }}>
            Thiết lập các mức hoàn học phí theo số ngày nghỉ phép liên tiếp.
            Hệ thống sẽ chọn mức cao nhất phù hợp cho từng đợt nghỉ.
          </p>
          <div className="tier-list">
            <div className="tier-header">
              <span>Số ngày nghỉ</span>
              <span>Giảm (%)</span>
              <span></span>
            </div>
            {items.map(item => (
              <div key={item.id} className="tier-item">
                <input
                  type="number"
                  min="1"
                  value={item.days}
                  onChange={(e) => handleUpdateItem(item.id, 'days', e.target.value.replace(/\D/g, ''))}
                  placeholder="VD: 6"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={item.percent}
                  onChange={(e) => handleUpdateItem(item.id, 'percent', e.target.value.replace(/\D/g, ''))}
                  placeholder="VD: 30"
                />
                <button type="button" className="btn-remove-tier" onClick={() => handleRemoveItem(item.id)}>×</button>
              </div>
            ))}
            <button type="button" className="btn-add-tier" onClick={handleAddItem}>
              <Plus size={16} /> Thêm mức mới
            </button>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-confirm" onClick={handleClose}>Xong</button>
        </div>
      </div>
    </div>,
    document.body
  );
};

const ConfigManager = () => {
  const { config, refreshConfig } = useConfig();
  const [formData, setFormData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [isTruTienAnModalOpen, setIsTruTienAnModalOpen] = useState(false);
  const [isNghiLienTiepModalOpen, setIsNghiLienTiepModalOpen] = useState(false);
  const [syncingSecrets, setSyncingSecrets] = useState(false);

  useEffect(() => {
    if (config) {
      const matbaoDefaults = getMatBaoInvoiceDefaults(config);
      setFormData({
        ...config,
        hangmucthu: Array.isArray(config.hangmucthu) ? config.hangmucthu.join('\n') : '',
        hangmucchi: Array.isArray(config.hangmucchi) ? config.hangmucchi.join('\n') : '',
        phanquyenrole: {
          'Quản lý': { full: true },
          'Nhân viên VP': { full: false, tabs: [] },
          'Nhân viên': { full: false, tabs: ['overview'] },
          ...(config.phanquyenrole || {})
        },
        tinhhocphi: config.tinhhocphi || {
          available: ['khoa', 'buoi', 'thang'],
          selected: ['khoa', 'buoi', 'thang']
        },
        cotdiemdanh: config.cotdiemdanh || {
          available: ['comat', 'vangP', 'vangKP'],
          selected: ['comat', 'vangP', 'vangKP']
        },
        nghilientiep: normalizeConsecutiveRefundConfig(config.nghilientiep, config),
        trutienan: typeof config.trutienan === 'string' && config.trutienan.trim().startsWith('{') ? JSON.parse(config.trutienan) : config.trutienan,
        tiendangoai: config.tiendangoai || '0',
        tienhoct7: config.tienhoct7 || '0',
        xinnghitruocmaygio: config.xinnghitruocmaygio || '08:00',
        qr_template: config.qr_template || '[mahv] Dong HP thang [ngaybatdau]',
        matbao_base_url: config.matbao_base_url || '',
        matbao_mst: config.matbao_mst || '',
        matbao_username: config.matbao_username || '',
        matbao_password: config.matbao_password || '',
        matbao_khmshdon: matbaoDefaults.khmshDon,
        matbao_khhdon: matbaoDefaults.khhDon,
        matbao_loaihdon: String(matbaoDefaults.loaiHDon),
        matbao_hinhthuctt: matbaoDefaults.hinhThucTT
      });
    }
  }, [config]);



  if (!formData) return <div className="loading-state"><Loader2 className="spinner" /> Đang tải cấu hình...</div>;

  const handleSave = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg({ type: '', text: '' });

    const {
      matbao_khmshdon,
      matbao_khhdon,
      matbao_loaihdon,
      matbao_hinhthuctt,
      ...configFields
    } = formData;

    const payload = {
      ...configFields,
      hangmucthu: formData.hangmucthu.split('\n').map(s => s.trim()).filter(s => s),
      hangmucchi: formData.hangmucchi.split('\n').map(s => s.trim()).filter(s => s),
      sonhanvientrogiang: Math.max(0, Math.min(3, parseInt(formData.sonhanvientrogiang) || 0)),
      ngayquahan: Math.max(0, parseInt(formData.ngayquahan) || 0),
      nghilientiep: normalizeConsecutiveRefundConfig(formData.nghilientiep, formData),
      qr_template: (formData.qr_template || '').trim()
    };

    try {
      const { data: existing } = await supabase.from('tbl_config').select('id').single();
      let error;
      if (existing) {
        ({ error } = await supabase.from('tbl_config').update(payload).eq('id', existing.id));
      } else {
        ({ error } = await supabase.from('tbl_config').insert([payload]));
      }

      if (error) throw error;

      const matbaoDefaults = saveMatBaoInvoiceDefaults({
        khmshDon: matbao_khmshdon,
        khhDon: matbao_khhdon,
        loaiHDon: matbao_loaihdon,
        hinhThucTT: matbao_hinhthuctt,
        configId: existing?.id || null
      });

      setMsg({ type: 'success', text: 'Đã lưu cấu hình hệ thống thành công!' });
      insertLog(`[CẤU HÌNH] Bảng: tbl_config | Chi tiết: Cập nhật cấu hình hệ thống (Tên trường: ${formData.tencongty || '_'}, QR Template: ${formData.qr_template || '_'}, SĐT: ${formData.sdtcongty || '_'}, Ngày quá hạn: ${formData.ngayquahan || '0'}, HĐ Mắt Bão: Mẫu ${matbaoDefaults.khmshDon} - Ký hiệu ${matbaoDefaults.khhDon} - ${matbaoDefaults.loaiHDon === 1 ? 'Phát hành' : 'Nháp'})`);
      refreshConfig();
    } catch (err) {
      console.error(err);
      setMsg({ type: 'error', text: 'Lỗi khi lưu cấu hình: ' + err.message });
    }
    setLoading(false);
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.png')) {
      return setMsg({ type: 'error', text: 'Vui lòng chỉ upload file PNG.' });
    }

    try {
      const fileName = `${SUPABASE_SCHEMA}/config/logo_${Date.now()}.png`;
      let logoUrl = '';
      let r2Success = false;

      if (config?.r2_endpoint && config?.r2_access_key_id && config?.r2_secret_access_key && config?.r2_bucket_name) {
        try {
          logoUrl = await uploadToR2(
            file,
            config.r2_endpoint,
            config.r2_access_key_id,
            config.r2_secret_access_key,
            config.r2_bucket_name,
            config.r2_public_url,
            { key: fileName }
          );
          if (logoUrl) r2Success = true;
        } catch (r2Err) {
          console.warn('R2 logo upload failed, falling back to Supabase Storage:', r2Err);
        }
      }

      if (!r2Success) {
        const { error } = await supabase.storage.from('assets').upload(fileName, file);

        if (error) {
          const reader = new FileReader();
          reader.readAsDataURL(file);
          reader.onload = async () => {
            setFormData({ ...formData, logo: reader.result, appleicon: reader.result });
            setMsg({ type: 'success', text: 'Đã cập nhật Logo (Local Base64).' });
          };
          return;
        }

        const { data: { publicUrl } } = supabase.storage.from('assets').getPublicUrl(fileName);
        logoUrl = publicUrl;
      }

      setFormData({ ...formData, logo: logoUrl, appleicon: logoUrl });
      setMsg({ type: 'success', text: 'Đã tải lên logo mới thành công!' });
      insertLog(`[CẤU HÌNH] Bảng: tbl_config | Chi tiết: Tải lên logo trường mới`);
    } catch (err) {
      console.error(err);
      setMsg({ type: 'error', text: 'Lỗi upload: ' + err.message });
    }
  };

  const togglePermission = (role, tabId) => {
    const pq = { ...(formData.phanquyenrole || {}) };
    const currentRole = pq[role] || { full: false, tabs: [], subTabs: {} };
    const currentTabs = [...(currentRole.tabs || [])];
    const currentSubTabs = { ...(currentRole.subTabs || {}) };
    const tabOpt = TAB_OPTIONS.find(opt => opt.id === tabId);
    const isChecked = currentTabs.includes(tabId) || (tabId === 'employees' && currentTabs.includes('timesheet'));

    let nextTabs;
    if (isChecked) {
      nextTabs = currentTabs.filter(id => id !== tabId && (tabId !== 'employees' || id !== 'timesheet'));
      if (tabOpt?.subTabs) {
        currentSubTabs[tabId] = [];
      }
    } else {
      nextTabs = [...currentTabs, tabId];
      if (tabOpt?.subTabs) {
        currentSubTabs[tabId] = tabOpt.subTabs.map(s => s.id);
      }
    }

    pq[role] = { ...currentRole, tabs: nextTabs, subTabs: currentSubTabs };
    setFormData({ ...formData, phanquyenrole: pq });
  };

  const toggleSubPermission = (role, parentTabId, subTabId) => {
    const pq = { ...(formData.phanquyenrole || {}) };
    const currentRole = pq[role] || { full: false, tabs: [], subTabs: {} };
    const tabOpt = TAB_OPTIONS.find(opt => opt.id === parentTabId);
    const existingSubTabs = getRoleSubTabs(currentRole, tabOpt);

    const nextSubTabsForParent = existingSubTabs.includes(subTabId)
      ? existingSubTabs.filter(id => id !== subTabId)
      : [...existingSubTabs, subTabId];

    const currentTabs = (currentRole.tabs || []).filter(id => parentTabId !== 'employees' || id !== 'timesheet');
    const nextTabs = nextSubTabsForParent.length > 0
      ? Array.from(new Set([...currentTabs, parentTabId]))
      : currentTabs.filter(id => id !== parentTabId);

    pq[role] = {
      ...currentRole,
      tabs: nextTabs,
      subTabs: {
        ...(currentRole.subTabs || {}),
        [parentTabId]: nextSubTabsForParent
      }
    };
    setFormData({ ...formData, phanquyenrole: pq });
  };

  const setOverviewReportMode = (role, reportId, mode) => {
    const pq = { ...(formData.phanquyenrole || {}) };
    const currentRole = pq[role] || { full: false, tabs: [], subTabs: {} };
    pq[role] = {
      ...currentRole,
      overviewReportModes: {
        ...(currentRole.overviewReportModes || {}),
        [reportId]: mode
      }
    };
    setFormData({ ...formData, phanquyenrole: pq });
  };

  const toggleFull = (role) => {
    const pq = { ...formData.phanquyenrole };
    if (!pq[role]) pq[role] = { full: false, tabs: [] };
    pq[role].full = !pq[role].full;
    setFormData({ ...formData, phanquyenrole: pq });
  };

  const handleToggleTinhHocPhi = (val) => {
    const thp = { ...formData.tinhhocphi };
    if (!thp.selected) thp.selected = [];

    if (thp.selected.includes(val)) {
      thp.selected = thp.selected.filter(i => i !== val);
    } else {
      thp.selected = [...thp.selected, val];
    }
    setFormData({ ...formData, tinhhocphi: thp });
  };

  const handleToggleCotDiemDanh = (val) => {
    const cdd = { ...formData.cotdiemdanh };
    if (!cdd.selected) cdd.selected = [];

    if (cdd.selected.includes(val)) {
      cdd.selected = cdd.selected.filter(i => i !== val);
    } else {
      cdd.selected = [...cdd.selected, val];
    }
    setFormData({ ...formData, cotdiemdanh: cdd });
  };

  const trutienanTiers = (typeof formData.trutienan === 'object' && formData.trutienan !== null) ? formData.trutienan : {};
  const consecutiveRefundConfig = normalizeConsecutiveRefundConfig(formData.nghilientiep, formData);

  return (
    <div className="config-manager">
      <div className="config-header">
        <div className="h-left">
          <ShieldCheck size={28} className="text-primary" />
          <div>
            <h2>Cấu hình Hệ thống</h2>
            <p>Dành cho Quản trị viên - Thiết lập thương hiệu & phân quyền</p>
          </div>
        </div>
        <button onClick={handleSave} className="btn-save" disabled={loading}>
          {loading ? <Loader2 size={18} className="spinner" /> : <Save size={18} />}
          <span>Lưu thay đổi</span>
        </button>
      </div>

      {msg.text && (
        <div className={`config-alert ${msg.type}`}>
          {msg.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{msg.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="config-body">
        {/* Row 1: Brand & Logo */}
        <section className="config-section main-row">
          <div className="section-title">
            <Globe size={20} />
            <h3>Nhận diện Thương hiệu</h3>
          </div>
          <div className="brand-grid">
            <div className="logo-upload-group" style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
              <div className="logo-upload">
                <label>Logo Web (Favicon, Apple Touch Icon & Sidebar)</label>
                <div className="logo-preview-box">
                  {formData.logo ? <img src={formData.logo} alt="Preview" /> : <div className="no-img">No Logo</div>}
                  <div className="upload-overlay">
                    <Upload size={24} />
                    <input type="file" accept="image/png" onChange={handleLogoUpload} />
                  </div>
                </div>
                <p className="hint">Chỉ chấp nhận .png | Max 2MB</p>
              </div>
            </div>
            <div className="form-fields">
              <div className="form-group">
                <label>Tên Website</label>
                <input type="text" value={formData.tenweb} onChange={e => setFormData({ ...formData, tenweb: e.target.value })} placeholder="VD: EASY4SCHOOL" />
              </div>
              <div className="form-group">
                <label>Mô tả Website (Meta Desc)</label>
                <input type="text" value={formData.motaweb} onChange={e => setFormData({ ...formData, motaweb: e.target.value })} placeholder="VD: Hệ thống quản lý trung tâm ngoại ngữ..." />
              </div>
            </div>
          </div>
        </section>

        {/* Row 2: Company Info */}
        <section className="config-section">
          <div className="section-title">
            <Building2 size={20} />
            <h3>Thông tin Công ty</h3>
          </div>
          <div className="company-grid">
            <div className="form-group">
              <label>Tên Công ty (In trên phiếu)</label>
              <input type="text" value={formData.tencongty} onChange={e => setFormData({ ...formData, tencongty: e.target.value })} placeholder="VD: CÔNG TY TNHH ABC" />
            </div>
            <div className="form-group">
              <label>Địa chỉ</label>
              <input type="text" value={formData.diachicongty} onChange={e => setFormData({ ...formData, diachicongty: e.target.value })} placeholder="Số nhà, đường, quận..." />
            </div>
            <div className="form-group">
              <label>Số điện thoại</label>
              <input type="text" value={formData.sdtcongty} onChange={e => setFormData({ ...formData, sdtcongty: e.target.value })} placeholder="0xxx.xxx.xxx" />
            </div>
            <div className="form-group">
              <label>Số Giáo viên tối đa (1-3)</label>
              <input type="number" min="1" max="3" value={formData.sonhanvientrogiang} onChange={e => setFormData({ ...formData, sonhanvientrogiang: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Gia hạn thêm (Số ngày quá hạn)</label>
              <input type="number" min="0" value={formData.ngayquahan || 0} onChange={e => setFormData({ ...formData, ngayquahan: e.target.value })} />
            </div>
          </div>
        </section>

        {/* Row 2.5: Cloudflare R2 Config */}
        <section className="config-section">
          <div className="section-title">
            <Cloud size={20} />
            <h3>Cloud Storage (Cloudflare R2)</h3>
            <div className="status-badge" style={{ marginLeft: 'auto', background: formData.r2_enabled ? '#dcfce7' : '#f3f4f6', color: formData.r2_enabled ? '#166534' : '#6b7280', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>
              {formData.r2_enabled ? 'Đã kích hoạt' : 'Chưa kích hoạt'}
            </div>
          </div>
          <div className="gdrive-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem' }}>
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#f8fafc', padding: '10px 15px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ padding: '8px', background: formData.r2_enabled ? '#dcfce7' : '#f1f5f9', borderRadius: '6px', color: formData.r2_enabled ? '#16a34a' : '#64748b' }}>
                    <Cloud size={20} />
                  </div>
                  <div>
                    <span style={{ fontWeight: 600, display: 'block' }}>Kích hoạt lưu trữ Cloudflare R2</span>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Tải hình ảnh, tệp tin trực tiếp lên R2 tương thích S3 thay vì Supabase</span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={formData.r2_enabled}
                  onChange={e => setFormData({ ...formData, r2_enabled: e.target.checked })}
                  style={{ width: '20px', height: '20px', cursor: 'pointer' }}
                />
              </label>
            </div>

            {formData.r2_enabled && (
              <>
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label>R2 Endpoint URL</label>
                  <input
                    type="text"
                    value={formData.r2_endpoint || ''}
                    onChange={e => setFormData({ ...formData, r2_endpoint: e.target.value })}
                    placeholder="VD: https://<account_id>.r2.cloudflarestorage.com"
                  />
                </div>
                <div className="form-group">
                  <label>Access Key ID</label>
                  <input
                    type="text"
                    value={formData.r2_access_key_id || ''}
                    onChange={e => setFormData({ ...formData, r2_access_key_id: e.target.value })}
                    placeholder="Nhập Access Key ID"
                  />
                </div>
                <div className="form-group">
                  <label>Secret Access Key</label>
                  <input
                    type="password"
                    value={formData.r2_secret_access_key || ''}
                    onChange={e => setFormData({ ...formData, r2_secret_access_key: e.target.value })}
                    placeholder="Nhập Secret Access Key"
                  />
                </div>
                <div className="form-group">
                  <label>Bucket Name</label>
                  <input
                    type="text"
                    value={formData.r2_bucket_name || ''}
                    onChange={e => setFormData({ ...formData, r2_bucket_name: e.target.value })}
                    placeholder="VD: my-storage-bucket"
                  />
                </div>
                <div className="form-group">
                  <label>Public URL Mặc định (Custom Domain)</label>
                  <input
                    type="text"
                    value={formData.r2_public_url || ''}
                    onChange={e => setFormData({ ...formData, r2_public_url: e.target.value })}
                    placeholder="VD: https://media.example.com"
                  />
                  <p className="hint" style={{ marginTop: '5px' }}>
                    * Link kết nối tới domain truy cập công khai của Bucket.
                  </p>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Row 3: Wallets */}
        {formData.hienvithuchi && (
          <section className="config-section">
            <div className="section-title">
              <Wallet size={20} />
              <h3>Cấu hình Thanh toán (QR VietQR)</h3>
            </div>
            <div className="wallets-grid">
              {[1, 2, 3, 4].map(num => {
                const viKey = `vi${num}`;
                const vi = formData[viKey] || {};
                return (
                  <div key={viKey} className="wallet-card">
                    <div className="w-header">Ví / Ngân hàng {num}</div>
                    <div className="w-body">
                      <input type="text" placeholder="Tên hiển thị" value={vi.name || ''} onChange={e => setFormData({ ...formData, [viKey]: { ...vi, name: e.target.value } })} />
                      <input type="text" placeholder="Bank ID (Bin)" value={vi.bankId || ''} onChange={e => setFormData({ ...formData, [viKey]: { ...vi, bankId: e.target.value } })} />
                      <input type="text" placeholder="Số tài khoản" value={vi.accNo || ''} onChange={e => setFormData({ ...formData, [viKey]: { ...vi, accNo: e.target.value } })} />
                      <input type="text" placeholder="Tên chủ tài khoản" value={vi.accName || ''} onChange={e => setFormData({ ...formData, [viKey]: { ...vi, accName: e.target.value } })} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="qr-template-config-box" style={{ marginTop: '1.5rem', background: '#f8fafc', padding: '1.25rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <QrCode size={20} style={{ color: '#2563eb' }} />
                <h4 style={{ margin: 0, fontWeight: 700, color: '#1e293b', fontSize: '1rem' }}>Cấu hình nội dung chuyển khoản QR (qr_template)</h4>
              </div>
              <p style={{ margin: '0 0 10px 0', fontSize: '0.85rem', color: '#64748b' }}>
                Cú pháp nội dung chuyển khoản tự động áp dụng khi xuất thông báo thu học phí và mã QR thanh toán.
              </p>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                <input
                  type="text"
                  value={formData.qr_template || ''}
                  onChange={e => setFormData({ ...formData, qr_template: e.target.value })}
                  placeholder="VD: [mahv] Dong HP thang [ngaybatdau]"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem', fontWeight: 600, outline: 'none', background: '#fff' }}
                />
              </div>

              {/* Tag suggestions */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 600 }}>Thêm nhanh:</span>
                {[
                  { tag: '[mahv]', desc: 'Mã học viên' },
                  { tag: '[tenrutgon]', desc: 'Tên rút gọn' },
                  { tag: '[tenhv]', desc: 'Họ tên đầy đủ' },
                  { tag: '[ngaybatdau]', desc: 'Tháng/kỳ học' },
                  { tag: '[thoiluong]', desc: 'Thời lượng' },
                  { tag: '[tenlop]', desc: 'Tên lớp' },
                  { tag: '[mahd]', desc: 'Mã hóa đơn/thông báo' }
                ].map(item => (
                  <button
                    key={item.tag}
                    type="button"
                    title={item.desc}
                    onClick={() => {
                      const current = formData.qr_template || '';
                      const next = current ? `${current} ${item.tag}` : item.tag;
                      setFormData({ ...formData, qr_template: next });
                    }}
                    style={{
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1d4ed8',
                      padding: '4px 10px',
                      borderRadius: '16px',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span>+ {item.tag}</span>
                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>({item.desc})</span>
                  </button>
                ))}
              </div>

              {/* Live Preview */}
              <div style={{ background: '#ffffff', padding: '12px 14px', borderRadius: '8px', border: '1px dashed #3b82f6', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#2563eb' }}>👁️ Xem trước nội dung QR:</span>
                <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#0f172a', background: '#f1f5f9', padding: '4px 10px', borderRadius: '6px' }}>
                  {formatQRTransferContent(formData.qr_template, {
                    mahv: 'HV00021',
                    tenhv: 'Trần Bảo An',
                    tenlop: 'Lớp Mầm 1',
                    ngaybatdau: new Date().toISOString(),
                    mahd: 'TB00045',
                    thoiluong: '10/2026'
                  }) || '(Mặc định: HV00021 Bảo An)'}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Row: Cấu hình Hóa đơn điện tử Mắt Bão */}
        <section className="config-section">
          <div className="section-title">
            <FileCheck2 size={20} color="#dc2626" />
            <h3>Cấu hình Hóa Đơn Điện Tử Mắt Bão (MIFI)</h3>
          </div>
          <p className="hint" style={{ marginTop: '-8px', marginBottom: '16px' }}>
            Thông tin kết nối phát hành Hóa Đơn Đỏ được lưu trực tiếp vào bảng <code>tbl_config</code> (schema truongla) và sử dụng bởi Supabase Edge Function.
          </p>
          <p className="hint" style={{ marginTop: '-8px', marginBottom: '16px' }}>
            Mẫu số, ký hiệu mẫu, loại hóa đơn (Nháp / Phát hành) và hình thức thanh toán là mặc định khi xuất Hóa Đơn Đỏ. Phần &quot;Tùy chọn hóa đơn&quot; trong form xuất hóa đơn sẽ bị khóa và lấy đúng theo cấu hình này.
          </p>
          <div className="form-grid">
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label>Base API URL</label>
              <input
                type="text"
                value={formData.matbao_base_url || ''}
                onChange={e => setFormData({ ...formData, matbao_base_url: e.target.value })}
                placeholder="VD: https://demo-api-hddt.matbao.in:11443"
              />
            </div>
            <div className="form-group">
              <label>Mã số thuế (MST)</label>
              <input
                type="text"
                value={formData.matbao_mst || ''}
                onChange={e => setFormData({ ...formData, matbao_mst: e.target.value })}
                placeholder="VD: 0302712571-999"
              />
            </div>
            <div className="form-group">
              <label>Tên đăng nhập (TDNhap)</label>
              <input
                type="text"
                value={formData.matbao_username || ''}
                onChange={e => setFormData({ ...formData, matbao_username: e.target.value })}
                placeholder="Nhập tên tài khoản API Mắt Bão"
              />
            </div>
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label>Mật khẩu (MKhau)</label>
              <input
                type="password"
                value={formData.matbao_password || ''}
                onChange={e => setFormData({ ...formData, matbao_password: e.target.value })}
                placeholder="Nhập mật khẩu tài khoản API Mắt Bão"
              />
            </div>
            <div className="form-group">
              <label>Mẫu số hóa đơn</label>
              <input
                type="text"
                value={formData.matbao_khmshdon || ''}
                onChange={e => setFormData({ ...formData, matbao_khmshdon: e.target.value })}
                placeholder="VD: 1 (Hóa đơn GTGT)"
              />
            </div>
            <div className="form-group">
              <label>Ký hiệu mẫu hóa đơn</label>
              <input
                type="text"
                value={formData.matbao_khhdon || ''}
                onChange={e => setFormData({ ...formData, matbao_khhdon: e.target.value.toUpperCase() })}
                placeholder="VD: C26TAT"
              />
            </div>
            <div className="form-group">
              <label>Loại hóa đơn khi xuất</label>
              <select
                value={String(formData.matbao_loaihdon ?? '0')}
                onChange={e => setFormData({ ...formData, matbao_loaihdon: e.target.value })}
              >
                <option value="0">0 - Hóa đơn nháp (Draft)</option>
                <option value="1">1 - Phát hành chính thức (Publish)</option>
              </select>
            </div>
            <div className="form-group">
              <label>Hình thức thanh toán</label>
              <input
                type="text"
                value={formData.matbao_hinhthuctt || ''}
                onChange={e => setFormData({ ...formData, matbao_hinhthuctt: e.target.value })}
                placeholder="VD: TM/CK"
              />
            </div>
          </div>
        </section>

        {/* Row 4: Categories & Tuition Config */}
        <section className="config-section categories-row">
          <div className="cat-col" style={{ flex: 1.5 }}>
            <div className="section-title">
              <ListChecks size={20} />
              <h3>Hạng mục Thu</h3>
            </div>
            <textarea rows="6" value={formData.hangmucthu} onChange={e => setFormData({ ...formData, hangmucthu: e.target.value })} placeholder="Nhập mỗi dòng một hạng mục..." />
          </div>
          <div className="cat-col" style={{ flex: 1.5 }}>
            <div className="section-title">
              <ListChecks size={20} />
              <h3>Hạng mục Chi</h3>
            </div>
            <textarea rows="6" value={formData.hangmucchi} onChange={e => setFormData({ ...formData, hangmucchi: e.target.value })} placeholder="Nhập mỗi dòng một hạng mục..." />
          </div>
          <div className="cat-col" style={{ flex: 1, minWidth: '200px' }}>
            <div className="section-title">
              <DollarSign size={20} />
              <h3>Cấu hình Tính học phí</h3>
            </div>
            <div className="tuition-config-list" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.tinhhocphi?.selected?.includes('khoa')}
                  onChange={() => handleToggleTinhHocPhi('khoa')}
                />
                <span>Học phí theo Khóa</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.tinhhocphi?.selected?.includes('thang')}
                  onChange={() => handleToggleTinhHocPhi('thang')}
                />
                <span>Học phí theo Tháng</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.tinhhocphi?.selected?.includes('buoi')}
                  onChange={() => handleToggleTinhHocPhi('buoi')}
                />
                <span>Học phí theo Buổi</span>
              </label>
              <div style={{ marginTop: '0.5rem', borderTop: '1px solid #eee', paddingTop: '0.5rem' }}>
                <div className="form-group">
                  <label style={{ fontSize: '0.85rem', color: '#db2777', fontWeight: 700 }}>Số tiền ăn trừ/ngày nghỉ</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setIsTruTienAnModalOpen(true)}
                      style={{
                        flex: 1,
                        padding: '8px',
                        fontSize: '0.85rem',
                        background: '#fdf2f8',
                        border: '1px solid #fce7f3',
                        borderRadius: '8px',
                        color: '#be185d',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {Object.keys(trutienanTiers).length > 0 ? `Đã cấu hình ${Object.keys(trutienanTiers).length} mức` : 'Nhấp để cấu hình chi tiết'}
                    </button>
                  </div>
                </div>
                <div className="form-group" style={{ marginTop: '0.5rem' }}>
                  <label style={{ fontSize: '0.85rem', color: '#db2777', fontWeight: 700 }}>Số tiền học trừ/ngày nghỉ</label>
                  <input
                    type="text"
                    value={formatCurrency(formData.trutiennghi || '')}
                    onChange={(e) => setFormData({ ...formData, trutiennghi: e.target.value.replace(/,/g, '').replace(/\D/g, '') })}
                    placeholder="VD: 20,000"
                    style={{ fontSize: '0.9rem', padding: '4px 8px' }}
                  />
                </div>
                <div className="form-group" style={{ marginTop: '0.5rem' }}>
                  <label style={{ fontSize: '0.85rem', color: '#db2777', fontWeight: 700 }}>Số tiền trừ dã ngoại</label>
                  <input
                    type="text"
                    value={formatCurrency(formData.tiendangoai || '')}
                    onChange={(e) => setFormData({ ...formData, tiendangoai: e.target.value.replace(/,/g, '').replace(/\D/g, '') })}
                    placeholder="VD: 50,000"
                    style={{ fontSize: '0.9rem', padding: '4px 8px' }}
                  />
                </div>
                <div style={{ marginTop: '0.8rem', padding: '10px', background: '#fff5f7', borderRadius: '8px', border: '1px solid #fce7f3' }}>
                  <div className="section-subtitle" style={{ fontSize: '0.8rem', fontWeight: 800, color: '#be185d', marginBottom: '8px', textTransform: 'uppercase' }}>Hoàn học phí liên tiếp</div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setIsNghiLienTiepModalOpen(true)}
                      style={{
                        flex: 1,
                        padding: '8px',
                        fontSize: '0.85rem',
                        background: '#fdf2f8',
                        border: '1px solid #fce7f3',
                        borderRadius: '8px',
                        color: '#be185d',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {Object.keys(consecutiveRefundConfig).length > 0 ? `Đã cấu hình ${Object.keys(consecutiveRefundConfig).length} mức` : 'Nhấp để cấu hình chi tiết'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="cat-col" style={{ flex: 1, minWidth: '200px' }}>
            <div className="section-title">
              <ListChecks size={20} />
              <h3>Cấu hình Điểm danh</h3>
            </div>
            <div className="tuition-config-list" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.cotdiemdanh?.selected?.includes('comat')}
                  onChange={() => handleToggleCotDiemDanh('comat')}
                />
                <span>Có mặt</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.cotdiemdanh?.selected?.includes('vangP')}
                  onChange={() => handleToggleCotDiemDanh('vangP')}
                />
                <span>Nghỉ phép</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={formData.cotdiemdanh?.selected?.includes('vangKP')}
                  onChange={() => handleToggleCotDiemDanh('vangKP')}
                />
                <span>Nghỉ không phép</span>
              </label>

              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #f1f5f9' }}>
                <div className="form-group">
                  <label style={{ fontSize: '0.85rem', color: '#1e293b', fontWeight: 700 }}>Hạn chót xin nghỉ học (HH:mm)</label>
                  <input
                    type="time"
                    value={formData.xinnghitruocmaygio || '08:00'}
                    onChange={e => setFormData({ ...formData, xinnghitruocmaygio: e.target.value })}
                    style={{ width: '100%', padding: '8px', borderRadius: '8px', border: '1px solid #e2e8f0' }}
                  />
                  <p className="hint" style={{ marginTop: '5px', fontSize: '0.75rem', color: '#64748b' }}>
                    Sau giờ này, đơn xin nghỉ trong ngày sẽ tự động tính là **Nghỉ không phép**.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="config-section">
          <div className="section-title">
            <CalendarDays size={20} />
            <h3>Ngày nghỉ lễ</h3>
          </div>
          <HolidayManager />
        </section>

        {/* Row 5: Roles & Permissions */}
        <section className="config-section">
          <div className="section-title">
            <ShieldCheck size={20} />
            <h3>Phân quyền Vai trò (Permissions)</h3>
          </div>
          <div className="roles-table-container">
            <table className="roles-table">
              <thead>
                <tr>
                  <th>Chức năng / Menu</th>
                  {ROLES.map(r => <th key={r}>{r}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>TOÀN QUYỀN (FULL)</strong></td>
                  {ROLES.map(r => (
                    <td key={r}>
                      <input type="checkbox" checked={formData.phanquyenrole[r]?.full} onChange={() => toggleFull(r)} />
                    </td>
                  ))}
                </tr>
                {TAB_OPTIONS.map(opt => (
                  <React.Fragment key={opt.id}>
                    <tr className={opt.subTabs ? 'roles-parent-row' : ''}>
                      <td style={{ textAlign: 'left', fontWeight: opt.subTabs ? 700 : 500 }}>{opt.label}</td>
                      {ROLES.map(r => {
                        const rolePerm = formData.phanquyenrole[r];
                        const isParentChecked = rolePerm?.full || (opt.subTabs
                          ? getRoleSubTabs(rolePerm, opt).length > 0
                          : rolePerm?.tabs?.includes(opt.id));
                        return (
                          <td key={r}>
                            <input
                              type="checkbox"
                              disabled={rolePerm?.full}
                              checked={Boolean(isParentChecked)}
                              onChange={() => togglePermission(r, opt.id)}
                            />
                          </td>
                        );
                      })}
                    </tr>
                    {opt.subTabs && opt.subTabs.map(sub => (
                      <tr key={`${opt.id}_${sub.id}`} className="roles-subtab-row">
                        <td style={{ textAlign: 'left', paddingLeft: '2.25rem', color: '#64748b', fontSize: '0.85rem' }}>
                          ↳ {sub.label}
                        </td>
                        {ROLES.map(r => {
                          const rolePerm = formData.phanquyenrole[r];
                          const isSubChecked = rolePerm?.full || getRoleSubTabs(rolePerm, opt).includes(sub.id);
                          return (
                            <td key={r}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <input
                                  type="checkbox"
                                  disabled={rolePerm?.full}
                                  checked={Boolean(isSubChecked)}
                                  onChange={() => toggleSubPermission(r, opt.id, sub.id)}
                                />
                                {sub.timeMode && isSubChecked && (
                                  <select
                                    value={getOverviewReportTimeMode(rolePerm, sub.id)}
                                    disabled={rolePerm?.full}
                                    onChange={(e) => setOverviewReportMode(r, sub.id, e.target.value)}
                                    style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.78rem', background: '#fff', cursor: 'pointer' }}
                                  >
                                    {OVERVIEW_REPORT_TIME_MODES.map(m => (
                                      <option key={m.value} value={m.value}>{m.label}</option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ marginTop: '0.5rem', fontSize: '0.78rem', color: '#64748b' }}>
            * Với "Báo cáo tài chính tổng hợp" và "Thống Kê Chi Tiết Ví": chọn "Tùy chỉnh thời gian" để người dùng tự chọn khoảng ngày, hoặc "Chỉ coi hôm nay" để chỉ hiển thị số liệu hôm nay.
          </p>
        </section>
        <TruTienAnModal
          isOpen={isTruTienAnModalOpen}
          onClose={() => setIsTruTienAnModalOpen(false)}
          initialData={formData.trutienan}
          onSave={(newTiers) => setFormData(prev => ({ ...prev, trutienan: newTiers }))}
        />
        <NghiLienTiepModal
          isOpen={isNghiLienTiepModalOpen}
          onClose={() => setIsNghiLienTiepModalOpen(false)}
          initialData={formData.nghilientiep}
          onSave={(newTiers) => setFormData(prev => ({ ...prev, nghilientiep: newTiers }))}
        />
      </form>
    </div>
  );
};

export default ConfigManager;
