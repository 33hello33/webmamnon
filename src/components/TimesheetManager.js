import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { supabase, baseSupabase, generateId, insertLog } from '../supabase';
import { Search, Save, Download, Users, ChevronLeft, ChevronRight, CheckCircle, AlertCircle, ArrowRight, Printer, Plus, Trash2, Info, X, Check } from 'lucide-react';
import * as XLSX from 'xlsx';
import './TimesheetManager.css';
import { useConfig } from '../ConfigContext';
import { parseEmployeeBankAccount, generateEmployeeBankQRUrl } from '../utils/qrHelper';

// Vietnamese Currency Reader helper
const READ_NUMBER_VN = (number) => {
   const defaultNumbers = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
   const units = ['', 'nghìn', 'triệu', 'tỉ', 'nghìn tỉ', 'triệu tỉ'];

   function readGroup(group, isFull) {
      let text = '';
      const tram = Math.floor(group / 100);
      const chuc = Math.floor((group % 100) / 10);
      const donvi = group % 10;

      if (isFull || tram > 0) {
         text += defaultNumbers[tram] + ' trăm ';
      }

      if (chuc === 0) {
         if ((isFull || tram > 0) && donvi > 0) text += 'lẻ ';
      } else if (chuc === 1) {
         text += 'mười ';
      } else {
         text += defaultNumbers[chuc] + ' mươi ';
      }

      if (donvi > 0) {
         if (donvi === 1 && chuc > 1) {
            text += 'mốt ';
         } else if (donvi === 5 && chuc > 0) {
            text += 'lăm ';
         } else {
            text += defaultNumbers[donvi] + ' ';
         }
      }
      return text.trim();
   }

   if (number === 0) return 'Không đồng';
   if (!number || isNaN(number)) return '';
   if (number < 0) return 'Âm ' + READ_NUMBER_VN(-number);

   let strVal = Math.floor(number).toString();
   let i = 0;
   let result = '';

   while (strVal.length > 0) {
      let groupLen = strVal.length % 3 || 3;
      let groupVal = parseInt(strVal.substring(0, groupLen), 10);
      strVal = strVal.substring(groupLen);

      if (groupVal > 0) {
         let groupText = readGroup(groupVal, i > 0);
         result += groupText + ' ' + units[strVal.length / 3] + ' ';
      }
      i++;
   }

   result = result.trim();
   if (!result) return 'Không đồng';

   // Capitalize first letter and append 'đồng'
   return (result.charAt(0) || '').toUpperCase() + result.slice(1) + ' đồng';
};

const pCur = (val) => {
   if (val === undefined || val === null || val === '') return 0;
   const sVal = String(val).replace(/,/g, '');
   if (sVal === '-') return 0;
   const parsed = parseInt(sVal, 10);
   return isNaN(parsed) ? 0 : parsed;
};

const fCur = (val) => {
   if (val === undefined || val === null || val === '') return '0';
   const sVal = String(val).replace(/,/g, '');
   if (sVal === '-') return '-';
   const parsed = parseInt(sVal, 10);
   return isNaN(parsed) ? '0' : parsed.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

// Helper xóa dấu tiếng Việt và ký tự không hợp lệ cho tên file
const removeVietnameseTones = (str) => {
   if (!str) return '';
   return String(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[/\\?%*:|"<>]/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
};

const parseMonthValue = (thangStr) => {
   const match = String(thangStr || '').trim().match(/^(\d{1,2})[/.-](\d{4})$/);
   if (!match) return null;
   const month = parseInt(match[1], 10);
   const year = parseInt(match[2], 10);
   if (month < 1 || month > 12 || year < 2000) return null;
   return year * 12 + month;
};

const isDeletedSalaryRecord = (item) => {
   if (!item) return false;
   if (typeof item.daxoa === 'string' && item.daxoa.trim().toLowerCase() === 'đã xóa') return true;
   if (item.daxoa === true) return true;
   if (typeof item.trangthai === 'string' && item.trangthai.trim().toLowerCase() === 'đã xóa') return true;
   return false;
};

const buildStateFromSalaryRecord = (data, emp, walletOptions, currentUser) => {
   let parsedAllowances = [];
   let metaNgayCong = '';
   let metaNgayNghiPhep = '';

   if (data.phucap_khac) {
      let raw = data.phucap_khac;
      if (typeof raw === 'string') {
         try { raw = JSON.parse(raw); } catch (e) { raw = []; }
      }
      if (Array.isArray(raw)) {
         raw.forEach((item, idx) => {
            if (item && item._meta) {
               metaNgayCong = item.ngaycong !== undefined ? item.ngaycong : '';
               metaNgayNghiPhep = item.ngaynghiphep !== undefined ? item.ngaynghiphep : '';
            } else if (item) {
               parsedAllowances.push({
                  id: item.id || `pc_${Date.now()}_${idx}`,
                  ten: item.ten || item.name || '',
                  sotien: pCur(item.sotien || item.amount || 0)
               });
            }
         });
      } else if (typeof raw === 'number' && raw > 0) {
         parsedAllowances.push({
            id: `pc_legacy`,
            ten: 'Phụ cấp khác',
            sotien: raw
         });
      }
   }

   let parsedDeductions = [];
   if (data.khautru_khac2) {
      let raw = data.khautru_khac2;
      if (typeof raw === 'string') {
         try { raw = JSON.parse(raw); } catch (e) { raw = []; }
      }
      if (Array.isArray(raw)) {
         parsedDeductions = raw.map((item, idx) => ({
            id: item.id || `kt_${Date.now()}_${idx}`,
            ten: item.ten || item.name || '',
            sotien: pCur(item.sotien || item.amount || 0)
         }));
      }
   }

   return {
      parsedAllowances,
      parsedDeductions,
      formData: {
         manv: data.manv || emp.manv,
         tennv: data.tennv || emp.tennv,
         chucvu: data.chucvu || emp.role || 'Nhân viên',
         ngaycong: data.ngaycong !== undefined && data.ngaycong !== null ? data.ngaycong : metaNgayCong,
         ngaynghiphep: data.ngaynghiphep !== undefined && data.ngaynghiphep !== null ? data.ngaynghiphep : metaNgayNghiPhep,
         luongcoban: pCur(data.luongcoban),
         chuyencan: pCur(data.chuyencan),
         phucap_bhxh: pCur(data.phucap_bhxh),
         phucap_trachnhiem: pCur(data.phucap_trachnhiem),
         phucap_kidscamp: pCur(data.phucap_kidscamp),
         phucap_dilai: pCur(data.phucap_dilai),
         phucap_chuyenmon: pCur(data.phucap_chuyenmon),
         phucap_khac: 0,
         thuongle: pCur(data.thuongle),
         tangluong: pCur(data.tangluong),
         khautru_bhxh: pCur(data.khautru_bhxh),
         tamung: pCur(data.tamung),
         khautru_khac: pCur(data.khautru_khac),
         hinhthuc: data.hinhthuc || (walletOptions.length > 0 ? walletOptions[0].name : 'Tiền mặt'),
         nguoilap: data.nguoilap || currentUser?.tennv || currentUser?.manv || 'Quản lý',
         nguoiduyet: data.nguoiduyet || 'Người nhận lương',
         ghichu: data.ghichu || ''
      }
   };
};

export default function TimesheetManager({ currentUser, setActiveTab, setActiveSubTab }) {
   const { config } = useConfig();
   const schoolName = config?.tencongty || process.env.REACT_APP_COMPANY_NAME || 'TRƯỜNG MẦM NON';

   const walletOptions = useMemo(() => (config ? [
      { id: 'vi1', name: config.vi1?.name || '' },
      { id: 'vi2', name: config.vi2?.name || '' },
      { id: 'vi3', name: config.vi3?.name || '' },
      { id: 'vi4', name: config.vi4?.name || '' }
   ].filter(w => w.name && w.name.trim() !== '') : []), [config]);

   const [employees, setEmployees] = useState([]);
   const [searchTeacher, setSearchTeacher] = useState('');
   const [selectedEmployee, setSelectedEmployee] = useState(null);
   const [loading, setLoading] = useState(false);
   const [saving, setSaving] = useState(false);

   // Month state (defaults to current month: MM/YYYY)
   const [currentDate, setCurrentDate] = useState(new Date());
   const [monthDraft, setMonthDraft] = useState('');
   const [printSize, setPrintSize] = useState('a4');
   const monthPickerRef = useRef(null);
   const loadSeqRef = useRef(0);

   // Form data for Pay Slip
   const [formData, setFormData] = useState({
      manv: '',
      tennv: '',
      chucvu: '',
      ngaycong: '',
      ngaynghiphep: '',
      // Earnings
      luongcoban: 0,
      chuyencan: 0,
      phucap_bhxh: 0,
      phucap_trachnhiem: 0,
      phucap_kidscamp: 0,
      phucap_dilai: 0,
      phucap_chuyenmon: 0,
      phucap_khac: 0,
      thuongle: 0,
      tangluong: 0,
      // Deductions
      khautru_bhxh: 0,
      tamung: 0,
      khautru_khac: 0,
      // Meta
      hinhthuc: walletOptions.length > 0 ? walletOptions[0].name : 'Tiền mặt',
      nguoilap: currentUser?.tennv || currentUser?.manv || 'Quản lý',
      nguoiduyet: 'Người nhận lương',
      ghichu: ''
   });

   // Dynamic lists for custom allowances and deductions
   const [customAllowances, setCustomAllowances] = useState([]);
   const [customDeductions, setCustomDeductions] = useState([]);

   const [existingRecord, setExistingRecord] = useState(null);
   const [copiedFromMonth, setCopiedFromMonth] = useState(null);
   const [successModal, setSuccessModal] = useState({ isOpen: false, message: '', recordId: '' });
   const [warningModal, setWarningModal] = useState({ isOpen: false, title: '', message: '' });
   const [confirmSaveModal, setConfirmSaveModal] = useState(false);

   const monthStr = `${String(currentDate.getMonth() + 1).padStart(2, '0')}/${currentDate.getFullYear()}`;
   const monthPickerValue = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;

   // Giữ ô nhập tháng đồng bộ khi đổi kỳ lương bằng nút mũi tên / bộ chọn tháng
   useEffect(() => {
      setMonthDraft(monthStr);
   }, [monthStr]);

   // 1. Fetch employees
   useEffect(() => {
      const fetchEmployees = async () => {
         setLoading(true);
         try {
            const { data } = await supabase
               .from('tbl_nv')
               .select('*')
               .order('manv', { ascending: true });
            const valid = (data || []).filter(e => {
               const st = (e.trangthai || '').trim().toLowerCase();
               return st !== 'đã nghỉ' && st !== 'đã xóa';
            });
            setEmployees(valid);
            if (valid.length > 0) {
               setSelectedEmployee(prev => prev || valid[0]);
            }
         } catch (err) {
            console.error('Lỗi lấy danh sách NV:', err);
         } finally {
            setLoading(false);
         }
      };
      fetchEmployees();
   }, []);

   // 2. Fetch or initialize salary record for selected employee & month
   const loadSalaryForEmployee = useCallback(async (emp, dateObj) => {
      if (!emp) return;
      const targetMonthStr = `${String(dateObj.getMonth() + 1).padStart(2, '0')}/${dateObj.getFullYear()}`;
      const targetMonthVal = dateObj.getFullYear() * 12 + (dateObj.getMonth() + 1);
      const requestSeq = ++loadSeqRef.current;
      setLoading(true);
      try {
         // Lấy các phiếu lương của nhân viên để vừa kiểm tra tháng hiện tại vừa tìm tháng gần nhất nếu tháng mới chưa có dữ liệu
         let { data: rows, error } = await supabase
            .from('tbl_luong')
            .select('*')
            .eq('manv', emp.manv)
            .order('ngaylap', { ascending: false, nullsFirst: false })
            .order('maphieuluong', { ascending: false });

         if (error && (error.message || '').toLowerCase().includes('schema cache')) {
            const baseRes = await baseSupabase
               .from('tbl_luong')
               .select('*')
               .eq('manv', emp.manv)
               .order('ngaylap', { ascending: false, nullsFirst: false })
               .order('maphieuluong', { ascending: false });
            rows = baseRes.data;
            error = baseRes.error;
         }

         const allRows = (!error && Array.isArray(rows)) ? rows.filter(r => !isDeletedSalaryRecord(r)) : [];
         const data = allRows.find(r => (r.thang || '').trim() === targetMonthStr) || null;

         // Bỏ qua kết quả cũ nếu người dùng đã chuyển sang nhân viên/tháng khác
         if (requestSeq !== loadSeqRef.current) return;

         if (!error && data) {
            setExistingRecord(data);
            setCopiedFromMonth(null);
            const { parsedAllowances, parsedDeductions, formData: nextForm } = buildStateFromSalaryRecord(
               data,
               emp,
               walletOptions,
               currentUser
            );
            setCustomAllowances(parsedAllowances);
            setCustomDeductions(parsedDeductions);
            setFormData(nextForm);
         } else {
            setExistingRecord(null);

            // Tìm phiếu lương của tháng gần nhất trước tháng đang chọn để tự động ghi nhớ
            let latestPrevRecord = null;
            let latestPrevVal = -Infinity;
            for (const row of allRows) {
               const rowVal = parseMonthValue(row.thang);
               if (rowVal !== null && rowVal < targetMonthVal && rowVal > latestPrevVal) {
                  latestPrevVal = rowVal;
                  latestPrevRecord = row;
               }
            }

            if (latestPrevRecord) {
               const { parsedAllowances, parsedDeductions, formData: nextForm } = buildStateFromSalaryRecord(
                  latestPrevRecord,
                  emp,
                  walletOptions,
                  currentUser
               );
               setCustomAllowances(parsedAllowances);
               setCustomDeductions(parsedDeductions);
               setFormData(nextForm);
               setCopiedFromMonth((latestPrevRecord.thang || '').trim() || null);
            } else {
               setCopiedFromMonth(null);
               setCustomAllowances([]);
               setCustomDeductions([]);
               setFormData({
                  manv: emp.manv,
                  tennv: emp.tennv,
                  chucvu: emp.role || 'Nhân viên',
                  ngaycong: '',
                  ngaynghiphep: '',
                  luongcoban: pCur(emp.luongcoban || emp.luongtheobuoi || 0),
                  chuyencan: 0,
                  phucap_bhxh: 0,
                  phucap_trachnhiem: 0,
                  phucap_kidscamp: 0,
                  phucap_dilai: 0,
                  phucap_chuyenmon: 0,
                  phucap_khac: 0,
                  thuongle: 0,
                  tangluong: 0,
                  khautru_bhxh: 0,
                  tamung: 0,
                  khautru_khac: 0,
                  hinhthuc: walletOptions.length > 0 ? walletOptions[0].name : 'Tiền mặt',
                  nguoilap: currentUser?.tennv || currentUser?.manv || 'Quản lý',
                  nguoiduyet: 'Người nhận lương',
                  ghichu: ''
               });
            }
         }
      } catch (err) {
         console.error('Lỗi tải phiếu lương:', err);
      } finally {
         if (requestSeq === loadSeqRef.current) setLoading(false);
      }
   }, [currentUser, walletOptions]);

   useEffect(() => {
      if (selectedEmployee) {
         loadSalaryForEmployee(selectedEmployee, currentDate);
      }
   }, [selectedEmployee, currentDate, loadSalaryForEmployee]);

   // Handlers
   const handleSelectEmployee = (emp) => {
      setSelectedEmployee(emp);
   };

   const shiftMonth = (offset) => {
      // Luôn lấy ngày 1 để tránh nhảy tháng khi tháng đích có ít ngày hơn (vd. 31/01 + 1)
      const newD = new Date(currentDate.getFullYear(), currentDate.getMonth() + offset, 1);
      setCurrentDate(newD);
   };

   const goToMonth = (month, year) => {
      if (!Number.isFinite(month) || !Number.isFinite(year)) return;
      if (month < 1 || month > 12 || year < 2000) return;
      setCurrentDate(new Date(year, month - 1, 1));
   };

   // Ô "Tháng" chỉ áp dụng khi nhập đủ MM/YYYY rồi Enter hoặc rời ô,
   // tránh việc controlled input tự reset về giá trị cũ sau mỗi ký tự.
   const commitMonthDraft = () => {
      const match = String(monthDraft).trim().match(/^(\d{1,2})\s*[/.-]\s*(\d{4})$/);
      if (match) {
         const month = parseInt(match[1], 10);
         const year = parseInt(match[2], 10);
         if (month >= 1 && month <= 12 && year >= 2000) {
            goToMonth(month, year);
            return;
         }
      }
      setMonthDraft(monthStr);
   };

   const handleMonthPickerChange = (e) => {
      const value = String(e.target.value || '').trim();
      if (!value) return;
      // Hỗ trợ cả định dạng chuẩn YYYY-MM và MM/YYYY (trình duyệt không hỗ trợ type=month)
      const isoMatch = value.match(/^(\d{4})-(\d{1,2})$/);
      const vnMatch = value.match(/^(\d{1,2})[/.-](\d{4})$/);
      if (isoMatch) {
         goToMonth(parseInt(isoMatch[2], 10), parseInt(isoMatch[1], 10));
      } else if (vnMatch) {
         goToMonth(parseInt(vnMatch[1], 10), parseInt(vnMatch[2], 10));
      }
   };

   const handleOpenMonthPicker = () => {
      const input = monthPickerRef.current;
      if (!input) return;
      if (typeof input.showPicker === 'function') {
         try { input.showPicker(); } catch (err) { input.focus(); }
      } else {
         input.focus();
      }
   };

   const handleInputChange = (field, value) => {
      setCopiedFromMonth(null);
      setFormData(prev => ({
         ...prev,
         [field]: value
      }));
   };

   const handleNumberChange = (field, rawValue) => {
      setCopiedFromMonth(null);
      const num = pCur(rawValue);
      setFormData(prev => ({
         ...prev,
         [field]: num
      }));
   };

   // Dynamic Allowance Handlers
   const handleAddAllowance = () => {
      setCopiedFromMonth(null);
      setCustomAllowances(prev => [
         ...prev,
         { id: `pc_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`, ten: '', sotien: 0 }
      ]);
   };

   const handleUpdateAllowanceName = (id, newName) => {
      setCopiedFromMonth(null);
      setCustomAllowances(prev => prev.map(item => item.id === id ? { ...item, ten: newName } : item));
   };

   const handleUpdateAllowanceAmount = (id, rawVal) => {
      setCopiedFromMonth(null);
      const val = pCur(rawVal);
      setCustomAllowances(prev => prev.map(item => item.id === id ? { ...item, sotien: val } : item));
   };

   const handleRemoveAllowance = (id) => {
      setCopiedFromMonth(null);
      setCustomAllowances(prev => prev.filter(item => item.id !== id));
   };

   // Dynamic Deduction Handlers
   const handleAddDeduction = () => {
      setCopiedFromMonth(null);
      setCustomDeductions(prev => [
         ...prev,
         { id: `kt_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`, ten: '', sotien: 0 }
      ]);
   };

   const handleUpdateDeductionName = (id, newName) => {
      setCopiedFromMonth(null);
      setCustomDeductions(prev => prev.map(item => item.id === id ? { ...item, ten: newName } : item));
   };

   const handleUpdateDeductionAmount = (id, rawVal) => {
      setCopiedFromMonth(null);
      const val = pCur(rawVal);
      setCustomDeductions(prev => prev.map(item => item.id === id ? { ...item, sotien: val } : item));
   };

   const handleRemoveDeduction = (id) => {
      setCopiedFromMonth(null);
      setCustomDeductions(prev => prev.filter(item => item.id !== id));
   };

   // Calculations
   const tongPhuCapKhac = customAllowances.reduce((acc, cur) => acc + pCur(cur.sotien), 0);
   const tongKhauTruKhac2 = customDeductions.reduce((acc, cur) => acc + pCur(cur.sotien), 0);

   const tongThuNhap = (
      pCur(formData.luongcoban) +
      pCur(formData.chuyencan) +
      pCur(formData.phucap_bhxh) +
      pCur(formData.phucap_trachnhiem) +
      pCur(formData.phucap_kidscamp) +
      pCur(formData.phucap_dilai) +
      pCur(formData.phucap_chuyenmon) +
      tongPhuCapKhac +
      pCur(formData.thuongle) +
      pCur(formData.tangluong)
   );

   const tongKhauTru = (
      pCur(formData.khautru_bhxh) +
      pCur(formData.tamung) +
      pCur(formData.khautru_khac) +
      tongKhauTruKhac2
   );

   const thucNhan = tongThuNhap - tongKhauTru;
   const bangChuText = READ_NUMBER_VN(thucNhan);

   const employeeStk = useMemo(() => {
      const emp = employees.find(e => e.manv === formData.manv) || selectedEmployee;
      return emp?.stk || '';
   }, [employees, formData.manv, selectedEmployee]);
   const employeeBank = useMemo(() => parseEmployeeBankAccount(employeeStk), [employeeStk]);
   const employeeQRUrl = useMemo(
      () => generateEmployeeBankQRUrl(employeeStk, formData.tennv || '', {
         amount: thucNhan > 0 ? thucNhan : 0,
         infoText: `Thanh toán lương tháng ${monthStr}`
      }),
      [employeeStk, formData.tennv, thucNhan, monthStr]
   );

   // Save to Finance
   const handleRequestSaveToFinance = () => {
      if (!formData.manv || !formData.tennv) {
         setWarningModal({
            isOpen: true,
            title: 'Chưa chọn nhân viên',
            message: 'Vui lòng chọn hoặc nhập mã và tên nhân viên trước khi lưu.'
         });
         return;
      }
      setConfirmSaveModal(true);
   };

   const handleSaveToFinance = async () => {
      if (!formData.manv || !formData.tennv) {
         setWarningModal({
            isOpen: true,
            title: 'Chưa chọn nhân viên',
            message: 'Vui lòng chọn hoặc nhập mã và tên nhân viên trước khi lưu.'
         });
         return;
      }

      setSaving(true);
      try {
         let activeExisting = existingRecord || null;
         let maphieuluong = activeExisting?.maphieuluong || null;
         if (maphieuluong) {
            // Kiểm tra lại phiếu đang mở trên form để tránh lưu đè vào phiếu đã bị xóa ở màn hình Tài chính.
            let { data: currentRow, error: currentErr } = await supabase
               .from('tbl_luong')
               .select('maphieuluong,trangthai,ngaylap,daxoa')
               .eq('maphieuluong', maphieuluong)
               .maybeSingle();
            if (currentErr && (currentErr.message || '').toLowerCase().includes('schema cache')) {
               const baseRes = await baseSupabase
                  .from('tbl_luong')
                  .select('maphieuluong,trangthai,ngaylap,daxoa')
                  .eq('maphieuluong', maphieuluong)
                  .maybeSingle();
               currentRow = baseRes.data;
               currentErr = baseRes.error;
            }
            if (!currentErr && (!currentRow || isDeletedSalaryRecord(currentRow))) {
               activeExisting = null;
               maphieuluong = null;
            }
         }
         let fallbackRecord = null;
         if (!maphieuluong) {
            // Kiểm tra lại ngay trước khi tạo mã mới để tránh sinh thêm phiếu trùng
            // khi form chưa kịp tải phiếu đã có của tháng này (bỏ qua các phiếu đã xóa).
            let { data: existingRows, error: existingError } = await supabase
               .from('tbl_luong')
               .select('maphieuluong,trangthai,ngaylap,daxoa')
               .eq('manv', formData.manv)
               .eq('thang', monthStr)
               .order('ngaylap', { ascending: false, nullsFirst: false })
               .order('maphieuluong', { ascending: false });
            if (existingError && (existingError.message || '').toLowerCase().includes('schema cache')) {
               const baseRes = await baseSupabase
                  .from('tbl_luong')
                  .select('maphieuluong,trangthai,ngaylap,daxoa')
                  .eq('manv', formData.manv)
                  .eq('thang', monthStr)
                  .order('ngaylap', { ascending: false, nullsFirst: false })
                  .order('maphieuluong', { ascending: false });
               existingRows = baseRes.data;
            }
            const activeRows = Array.isArray(existingRows) ? existingRows.filter(r => !isDeletedSalaryRecord(r)) : [];
            fallbackRecord = activeRows.length > 0 ? activeRows[0] : null;
            maphieuluong = fallbackRecord?.maphieuluong || null;
         }
         if (!maphieuluong) {
            maphieuluong = await generateId('tbl_luong', 'maphieuluong', 'PL', 4);
         }

         // Prepare custom allowances JSON payload
         const phucapKhacPayload = customAllowances
            .filter(item => (item.ten || '').trim() !== '' || pCur(item.sotien) > 0)
            .map(item => ({
               ten: (item.ten || '').trim() || 'Phụ cấp khác',
               sotien: pCur(item.sotien)
            }));

         // Store ngaycong / ngaynghiphep in metadata to ensure persistence
         if (formData.ngaycong !== '' || formData.ngaynghiphep !== '') {
            phucapKhacPayload.push({
               _meta: true,
               ngaycong: formData.ngaycong,
               ngaynghiphep: formData.ngaynghiphep
            });
         }

         // Prepare custom deductions JSON payload (saved to tbl_luong.khautru_khac2)
         const khautruKhac2Payload = customDeductions
            .filter(item => (item.ten || '').trim() !== '' || pCur(item.sotien) > 0)
            .map(item => ({
               ten: (item.ten || '').trim() || 'Khấu trừ khác',
               sotien: pCur(item.sotien)
            }));

         const recordTrangthai = activeExisting?.trangthai || fallbackRecord?.trangthai || 'Chờ duyệt';
         const recordNgayLap = activeExisting?.ngaylap || fallbackRecord?.ngaylap || new Date().toISOString();

         const recordPayload = {
            maphieuluong,
            manv: formData.manv,
            tennv: formData.tennv,
            chucvu: formData.chucvu,
            thang: monthStr,
            luongcoban: pCur(formData.luongcoban),
            chuyencan: pCur(formData.chuyencan),
            phucap_bhxh: pCur(formData.phucap_bhxh),
            phucap_trachnhiem: pCur(formData.phucap_trachnhiem),
            phucap_kidscamp: pCur(formData.phucap_kidscamp),
            phucap_dilai: pCur(formData.phucap_dilai),
            phucap_chuyenmon: pCur(formData.phucap_chuyenmon),
            phucap_khac: phucapKhacPayload,
            thuongle: pCur(formData.thuongle),
            tangluong: pCur(formData.tangluong),
            tongthunhap: tongThuNhap,
            khautru_bhxh: pCur(formData.khautru_bhxh),
            tamung: pCur(formData.tamung),
            khautru_khac: pCur(formData.khautru_khac),
            khautru_khac2: khautruKhac2Payload,
            tongkhautru: tongKhauTru,
            thucnhan: thucNhan,
            bangchu: bangChuText,
            hinhthuc: formData.hinhthuc,
            nguoilap: formData.nguoilap || currentUser?.tennv || 'Hệ thống',
            nguoiduyet: formData.nguoiduyet || 'Người nhận lương',
            ghichu: formData.ghichu || '',
            trangthai: recordTrangthai,
            ngaylap: recordNgayLap
         };

         let res = await supabase.from('tbl_luong').upsert([recordPayload]);
         if (res.error) {
            console.warn('Query anchau.tbl_luong failed, trying public.tbl_luong fallback:', res.error);
            const baseRes = await baseSupabase.from('tbl_luong').upsert([recordPayload]);
            if (!baseRes.error) {
               res = baseRes;
            }
         }
         if (res.error) {
            throw new Error(res.error.message || res.error.details || JSON.stringify(res.error));
         }

         await insertLog(`[LƯU PHIẾU LƯƠNG] Mã: ${maphieuluong} | NV: ${formData.tennv} | Tháng: ${monthStr} | Thực nhận: ${fCur(thucNhan)}đ`);

         setCopiedFromMonth(null);
         setSuccessModal({
            isOpen: true,
            message: `Đã lưu phiếu lương tháng ${monthStr} cho nhân viên ${formData.tennv} (${formData.manv}) thành công lên tài chính với trạng thái "${recordTrangthai}"!`,
            recordId: maphieuluong
         });

         loadSalaryForEmployee(selectedEmployee, currentDate);

      } catch (err) {
         console.error('Lỗi khi lưu phiếu lương:', err);
         setWarningModal({
            isOpen: true,
            title: 'Lưu thất bại',
            message: 'Đã xảy ra lỗi khi lưu phiếu lương lên cơ sở dữ liệu: ' + (err.message || 'Lỗi không xác định')
         });
      } finally {
         setSaving(false);
      }
   };

   // Export to Excel (File name format: [tên nv] _ [tháng xuất])
   const handleExportExcel = () => {
      if (!formData.manv) return;

      const excelData = [
         [`PHIẾU LƯƠNG NHÂN VIÊN`],
         [`Tháng: ${monthStr}`],
         [`Mã nhân viên: ${formData.manv}`],
         [`Họ và tên: ${formData.tennv}`],
         [`Chức vụ: ${formData.chucvu}`]
      ];

      if (formData.ngaycong !== '' && formData.ngaycong !== undefined && formData.ngaycong !== null) {
         excelData.push([`Ngày công: ${formData.ngaycong}`]);
      }
      if (formData.ngaynghiphep !== '' && formData.ngaynghiphep !== undefined && formData.ngaynghiphep !== null) {
         excelData.push([`Ngày nghỉ phép: ${formData.ngaynghiphep}`]);
      }

      excelData.push(['']);
      excelData.push(['DANH MỤC', 'SỐ TIỀN (VNĐ)']);
      excelData.push(['--- KHOẢN THU NHẬP ---', '']);

      if (pCur(formData.luongcoban) > 0) excelData.push(['LƯƠNG CƠ BẢN', fCur(formData.luongcoban)]);
      if (pCur(formData.chuyencan) > 0) excelData.push(['CHUYÊN CẦN', fCur(formData.chuyencan)]);
      if (pCur(formData.phucap_bhxh) > 0) excelData.push(['PHỤ CẤP BHXH/BHYT/BHTN', fCur(formData.phucap_bhxh)]);
      if (pCur(formData.phucap_trachnhiem) > 0) excelData.push(['PHỤ CẤP TRÁCH NHIỆM', fCur(formData.phucap_trachnhiem)]);
      if (pCur(formData.phucap_kidscamp) > 0) excelData.push(['PHỤ CẤP KIDS CAMP', fCur(formData.phucap_kidscamp)]);
      if (pCur(formData.phucap_dilai) > 0) excelData.push(['PHỤ CẤP ĐI LẠI', fCur(formData.phucap_dilai)]);
      if (pCur(formData.phucap_chuyenmon) > 0) excelData.push(['PHỤ CẤP CHUYÊN MÔN', fCur(formData.phucap_chuyenmon)]);

      // Custom allowances
      customAllowances.forEach(item => {
         if (pCur(item.sotien) > 0) {
            excelData.push([(item.ten || 'PHỤ CẤP KHÁC').toUpperCase(), fCur(item.sotien)]);
         }
      });

      if (pCur(formData.thuongle) > 0) excelData.push(['THƯỞNG LỄ/TẾT', fCur(formData.thuongle)]);
      if (pCur(formData.tangluong) > 0) excelData.push(['TĂNG LƯƠNG', fCur(formData.tangluong)]);

      excelData.push(['TỔNG THU NHẬP', fCur(tongThuNhap)]);
      excelData.push(['']);

      if (tongKhauTru > 0) {
         excelData.push(['--- KHOẢN KHẤU TRỪ ---', '']);
         if (pCur(formData.khautru_bhxh) > 0) excelData.push(['KHẤU TRỪ BHXH/BHYT/BHTN', fCur(formData.khautru_bhxh)]);
         if (pCur(formData.tamung) > 0) excelData.push(['Tạm ứng', fCur(formData.tamung)]);
         if (pCur(formData.khautru_khac) > 0) excelData.push(['Khấu trừ khác', fCur(formData.khautru_khac)]);

         // Custom deductions
         customDeductions.forEach(item => {
            if (pCur(item.sotien) > 0) {
               excelData.push([(item.ten || 'KHẤU TRỪ KHÁC').toUpperCase(), fCur(item.sotien)]);
            }
         });

         excelData.push(['TỔNG KHẤU TRỪ', fCur(tongKhauTru)]);
         excelData.push(['']);
      }

      excelData.push(['THỰC NHẬN', fCur(thucNhan)]);
      excelData.push(['Bằng chữ', bangChuText]);
      if (formData.ghichu && formData.ghichu.trim()) {
         excelData.push(['Ghi chú', formData.ghichu]);
      }
      excelData.push(['']);
      excelData.push(['Người lập', 'Người nhận lương']);
      excelData.push([formData.nguoilap || '', formData.tennv || '']);

      const ws = XLSX.utils.aoa_to_sheet(excelData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "PhieuLuong");
      const rawEmpName = (formData.tennv || formData.manv || 'NhanVien').trim();
      const safeEmpName = removeVietnameseTones(rawEmpName) || 'NhanVien';
      const safeMonthStr = removeVietnameseTones(monthStr).replace(/\//g, '_');
      XLSX.writeFile(wb, `${safeEmpName}_${safeMonthStr}.xlsx`);
   };

   // Print A4 / A5 (Save as PDF) with format: [tên nv] _ [tháng xuất] (không dấu)
   const handlePrint = (size = 'a4') => {
      const targetSize = size === 'a5' ? 'a5' : 'a4';
      // Cập nhật ngay (đồng bộ) để @page và layout in đúng khổ giấy đã chọn
      flushSync(() => setPrintSize(targetSize));
      const originalTitle = document.title;
      const rawEmpName = (formData.tennv || formData.manv || 'NhanVien').trim();
      const safeEmpName = removeVietnameseTones(rawEmpName) || 'NhanVien';
      const safeMonthStr = removeVietnameseTones(monthStr).replace(/\//g, '_');
      document.title = `${safeEmpName}_${safeMonthStr}${targetSize === 'a5' ? '_A5' : '_A4'}`;
      window.print();
      setTimeout(() => {
         document.title = originalTitle;
      }, 1500);
   };

   const filteredEmployees = employees.filter(e => {
      const s = searchTeacher.toLowerCase();
      return (e.tennv || '').toLowerCase().includes(s) || (e.manv || '').toLowerCase().includes(s);
   });

   const navigateToSalaryApproval = () => {
      setSuccessModal({ isOpen: false, message: '', recordId: '' });
      if (setActiveTab) setActiveTab('finances');
      if (setActiveSubTab) setActiveSubTab('phieuluong');
   };

   return (
      <div className="timesheet-page animate-fade-in">
         <div className="ts-container">

            {/* Left sidebar: Employee selection list */}
            <div className="ts-left-panel">
               <div className="ts-panel-header">
                  <div className="ts-search-box">
                     <Search size={18} className="text-muted" />
                     <input
                        type="text"
                        placeholder="Tìm mã hoặc tên NV..."
                        value={searchTeacher}
                        onChange={(e) => setSearchTeacher(e.target.value)}
                     />
                  </div>
               </div>

               <div className="ts-employee-list">
                  {filteredEmployees.map(emp => (
                     <div
                        key={emp.manv}
                        className={`ts-emp-card ${selectedEmployee?.manv === emp.manv ? 'active' : ''}`}
                        onClick={() => handleSelectEmployee(emp)}
                     >
                        <div className="ts-emp-avatar">
                           <Users size={18} />
                        </div>
                        <div className="ts-emp-info">
                           <div className="ts-emp-name">{emp.tennv}</div>
                           <div className="ts-emp-sub">{emp.manv} • {emp.role || 'Nhân viên'}</div>
                        </div>
                     </div>
                  ))}
                  {filteredEmployees.length === 0 && (
                     <div className="ts-empty-list">Không tìm thấy nhân viên nào</div>
                  )}
               </div>
            </div>

            {/* Right panel: Main Pay Slip Sheet matching reference image */}
            <div className="ts-right-panel">

               {/* Top toolbar */}
               <div className="ts-toolbar">
                  <div className="ts-month-picker">
                     <button className="ts-btn-month" onClick={() => shiftMonth(-1)} title="Tháng trước">
                        <ChevronLeft size={18} />
                     </button>
                     <label
                        className="ts-month-display ts-month-pill"
                        title="Bấm để chọn kỳ lương"
                        onClick={handleOpenMonthPicker}
                     >
                        <span>Kỳ lương: Tháng {monthStr}</span>
                        <input
                           ref={monthPickerRef}
                           type="month"
                           className="ts-month-native"
                           value={monthPickerValue}
                           min="2000-01"
                           max="2100-12"
                           onChange={handleMonthPickerChange}
                           aria-label="Chọn kỳ lương"
                        />
                     </label>
                     <button className="ts-btn-month" onClick={() => shiftMonth(1)} title="Tháng sau">
                        <ChevronRight size={18} />
                     </button>
                  </div>

                  <div className="ts-actions">
                     <button className="ts-btn-secondary" onClick={handleExportExcel}>
                        <Download size={16} /> Xuất Excel
                     </button>
                     <button className="ts-btn-secondary" onClick={() => handlePrint('a4')}>
                        <Printer size={16} /> In Phiếu A4
                     </button>
                     <button className="ts-btn-secondary ts-btn-print-a5" onClick={() => handlePrint('a5')}>
                        <Printer size={16} /> In Phiếu A5
                     </button>
                     <button
                        className="ts-btn-primary"
                        onClick={handleRequestSaveToFinance}
                        disabled={saving || loading}
                     >
                        <Save size={18} /> {saving ? 'Đang lưu...' : 'Lưu lên tài chính'}
                     </button>
                  </div>
               </div>

               {/* PAY SLIP SHEET - Exact Table Replica */}
               <div className="ts-sheet-wrapper">
                  <div className="ts-pay-sheet">

                     {/* Sheet Title */}
                     <div className="ts-sheet-header">
                        <h2>PHIẾU LƯƠNG NHÂN VIÊN</h2>
                     </div>

                     {copiedFromMonth && (
                        <div className="ts-prefill-notice">
                           <Info size={16} />
                           <span>
                              Đang hiển thị dữ liệu tự động lấy từ tháng gần nhất (<strong>Tháng {copiedFromMonth}</strong>). Thông báo này sẽ tự ẩn khi bạn chỉnh sửa hoặc lưu phiếu.
                           </span>
                        </div>
                     )}

                     {/* Sheet Table Grid */}
                     <table className="ts-grid-table">
                        <tbody>
                           {/* Tháng */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Tháng</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <div className="ts-inline-flex">
                                    <input
                                       type="text"
                                       className="ts-input-raw"
                                       value={monthDraft}
                                       placeholder="MM/YYYY"
                                       onChange={(e) => setMonthDraft(e.target.value)}
                                       onBlur={commitMonthDraft}
                                       onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                             e.preventDefault();
                                             commitMonthDraft();
                                             e.currentTarget.blur();
                                          }
                                       }}
                                    />
                                    {existingRecord && (
                                       <span className={`ts-badge-status ${existingRecord.trangthai === 'Đã chi' ? 'bg-success' : 'bg-warning'}`}>
                                          {existingRecord.trangthai || 'Chờ duyệt'}
                                       </span>
                                    )}
                                 </div>
                              </td>
                           </tr>

                           {/* Mã nhân viên */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Mã nhân viên</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw text-primary fw-bold"
                                    placeholder="Nhập mã NV..."
                                    value={formData.manv}
                                    onChange={(e) => handleInputChange('manv', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Họ và tên */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Họ và tên</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw fw-bold"
                                    value={formData.tennv}
                                    onChange={(e) => handleInputChange('tennv', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Chức vụ */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Chức vụ</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw"
                                    value={formData.chucvu}
                                    onChange={(e) => handleInputChange('chucvu', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Ngày công */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Ngày công</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw"
                                    placeholder="Nhập số ngày công (ví dụ: 26)..."
                                    value={formData.ngaycong}
                                    onChange={(e) => handleInputChange('ngaycong', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Ngày nghỉ phép */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Ngày nghỉ phép</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw"
                                    placeholder="Nhập số ngày nghỉ phép (ví dụ: 0)..."
                                    value={formData.ngaynghiphep}
                                    onChange={(e) => handleInputChange('ngaynghiphep', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* HEADER SECTION 1: KHOẢN THU */}
                           <tr className="ts-section-header">
                              <td colSpan="4" className="fw-bold">KHOẢN THU NHẬP</td>
                           </tr>

                           {/* LƯƠNG CƠ BẢN */}
                           <tr>
                              <td className="ts-cell-label">LƯƠNG CƠ BẢN</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num"
                                    value={fCur(formData.luongcoban)}
                                    onChange={(e) => handleNumberChange('luongcoban', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* CHUYÊN CẦN */}
                           <tr>
                              <td className="ts-cell-label">CHUYÊN CẦN</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num"
                                    value={fCur(formData.chuyencan)}
                                    onChange={(e) => handleNumberChange('chuyencan', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* PHỤ CẤP BHXH/BHYT/BHTN */}
                           <tr>
                              <td className="ts-cell-label">PHỤ CẤP BHXH/BHYT/BHTN</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num"
                                    value={fCur(formData.phucap_bhxh)}
                                    onChange={(e) => handleNumberChange('phucap_bhxh', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* PHỤ CẤP TRÁCH NHIỆM */}
                           <tr>
                              <td className="ts-cell-label">PHỤ CẤP TRÁCH NHIỆM</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num"
                                    value={fCur(formData.phucap_trachnhiem)}
                                    onChange={(e) => handleNumberChange('phucap_trachnhiem', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* kids camp */}
                           <tr>
                              <td className="ts-cell-label">KIDS CAMP</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num"
                                    value={fCur(formData.phucap_kidscamp)}
                                    onChange={(e) => handleNumberChange('phucap_kidscamp', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Các phụ cấp khác tự nhập (lưu vào tbl_luong.phucap_khac json) */}
                           {customAllowances.map((item) => (
                              <tr key={item.id} className="ts-dynamic-row">
                                 <td className="ts-cell-label">
                                    <div className="ts-dynamic-label-wrapper">
                                       <input
                                          type="text"
                                          className="ts-input-raw ts-dynamic-name-input"
                                          placeholder="Tên phụ cấp khác..."
                                          value={item.ten}
                                          onChange={(e) => handleUpdateAllowanceName(item.id, e.target.value)}
                                       />
                                       <button
                                          type="button"
                                          className="ts-btn-remove-item"
                                          title="Xóa phụ cấp này"
                                          onClick={() => handleRemoveAllowance(item.id)}
                                       >
                                          <Trash2 size={14} />
                                       </button>
                                    </div>
                                 </td>
                                 <td className="ts-cell-input-td" colSpan="3">
                                    <input
                                       type="text"
                                       className="ts-input-num"
                                       placeholder="0"
                                       value={fCur(item.sotien)}
                                       onChange={(e) => handleUpdateAllowanceAmount(item.id, e.target.value)}
                                    />
                                 </td>
                              </tr>
                           ))}

                           {/* Nút thêm phụ cấp khác */}
                           <tr className="ts-row-add-action">
                              <td colSpan="4">
                                 <button
                                    type="button"
                                    className="ts-btn-add-dynamic"
                                    onClick={handleAddAllowance}
                                 >
                                    <Plus size={14} /> Thêm phụ cấp khác
                                 </button>
                              </td>
                           </tr>

                           {/* TỔNG THU NHẬP */}
                           <tr className="ts-row-total">
                              <td className="ts-cell-label fw-bold text-uppercase">TỔNG THU NHẬP</td>
                              <td className="ts-cell-input-td fw-bold text-success" colSpan="3">
                                 {fCur(tongThuNhap)} ₫
                              </td>
                           </tr>

                           {/* HEADER SECTION 2: KHOẢN KHẤU TRỪ */}
                           <tr className="ts-section-header">
                              <td colSpan="4" className="fw-bold">KHOẢN KHẤU TRỪ</td>
                           </tr>

                           {/* KHẤU TRỪ BHXH/BHYT/BHTN */}
                           <tr>
                              <td className="ts-cell-label">KHẤU TRỪ BHXH/BHYT/BHTN</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num text-danger"
                                    value={fCur(formData.khautru_bhxh)}
                                    onChange={(e) => handleNumberChange('khautru_bhxh', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Tạm ứng */}
                           <tr>
                              <td className="ts-cell-label">Tạm ứng</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num text-danger"
                                    value={fCur(formData.tamung)}
                                    onChange={(e) => handleNumberChange('tamung', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Khấu trừ khác */}
                           <tr>
                              <td className="ts-cell-label">Khấu trừ khác</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-num text-danger"
                                    value={fCur(formData.khautru_khac)}
                                    onChange={(e) => handleNumberChange('khautru_khac', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {/* Các khoản khấu trừ khác tự nhập (lưu vào tbl_luong.khautru_khac2 json) */}
                           {customDeductions.map((item) => (
                              <tr key={item.id} className="ts-dynamic-row">
                                 <td className="ts-cell-label">
                                    <div className="ts-dynamic-label-wrapper">
                                       <input
                                          type="text"
                                          className="ts-input-raw ts-dynamic-name-input"
                                          placeholder="Tên khoản khấu trừ..."
                                          value={item.ten}
                                          onChange={(e) => handleUpdateDeductionName(item.id, e.target.value)}
                                       />
                                       <button
                                          type="button"
                                          className="ts-btn-remove-item"
                                          title="Xóa khoản khấu trừ này"
                                          onClick={() => handleRemoveDeduction(item.id)}
                                       >
                                          <Trash2 size={14} />
                                       </button>
                                    </div>
                                 </td>
                                 <td className="ts-cell-input-td" colSpan="3">
                                    <input
                                       type="text"
                                       className="ts-input-num text-danger"
                                       placeholder="0"
                                       value={fCur(item.sotien)}
                                       onChange={(e) => handleUpdateDeductionAmount(item.id, e.target.value)}
                                    />
                                 </td>
                              </tr>
                           ))}

                           {/* Nút thêm khoản khấu trừ khác */}
                           <tr className="ts-row-add-action">
                              <td colSpan="4">
                                 <button
                                    type="button"
                                    className="ts-btn-add-dynamic ts-btn-add-danger"
                                    onClick={handleAddDeduction}
                                 >
                                    <Plus size={14} /> Thêm khoản khấu trừ khác
                                 </button>
                              </td>
                           </tr>

                           {/* TỔNG KHẤU TRỪ */}
                           <tr className="ts-row-total">
                              <td className="ts-cell-label fw-bold text-uppercase">TỔNG KHẤU TRỪ</td>
                              <td className="ts-cell-input-td fw-bold text-danger" colSpan="3">
                                 {fCur(tongKhauTru)} ₫
                              </td>
                           </tr>

                           {/* THỰC NHẬN */}
                           <tr className="ts-row-net">
                              <td className="ts-cell-label fw-bold text-uppercase fs-lg">THỰC NHẬN</td>
                              <td className="ts-cell-input-td fw-bold text-primary fs-lg" colSpan="3">
                                 {fCur(thucNhan)} ₫
                              </td>
                           </tr>

                           {/* Bằng chữ */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Bằng chữ</td>
                              <td className="ts-cell-input-td fst-italic" colSpan="3">
                                 {bangChuText}
                              </td>
                           </tr>

                           {/* Hình thức thanh toán & Ghi chú */}
                           <tr>
                              <td className="ts-cell-label fw-bold">Hình thức chi trả</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <select
                                    className="ts-select-raw"
                                    value={formData.hinhthuc}
                                    onChange={(e) => handleInputChange('hinhthuc', e.target.value)}
                                 >
                                    {walletOptions.length === 0 && <option value="Tiền mặt">Tiền mặt</option>}
                                    {walletOptions.map(w => (
                                       <option key={w.id} value={w.name}>{w.name}</option>
                                    ))}
                                 </select>
                              </td>
                           </tr>

                           <tr>
                              <td className="ts-cell-label fw-bold">Ghi chú</td>
                              <td className="ts-cell-input-td" colSpan="3">
                                 <input
                                    type="text"
                                    className="ts-input-raw"
                                    placeholder="Nhập ghi chú chi tiết phiếu lương (nếu có)..."
                                    value={formData.ghichu}
                                    onChange={(e) => handleInputChange('ghichu', e.target.value)}
                                 />
                              </td>
                           </tr>

                           {employeeQRUrl && (
                              <tr>
                                 <td className="ts-cell-label fw-bold">QR nhận lương</td>
                                 <td className="ts-cell-input-td" colSpan="3">
                                    <div className="ts-emp-qr">
                                       <img
                                          className="ts-emp-qr-img"
                                          src={employeeQRUrl}
                                          alt="Mã QR tài khoản nhân viên"
                                       />
                                       <div className="ts-emp-qr-info">
                                          <div className="ts-emp-qr-title">QUÉT MÃ QR ĐỂ CHUYỂN KHOẢN LƯƠNG</div>
                                          <div>STK: <b>{employeeBank?.accNo}</b> - Ngân hàng (BIN): <b>{employeeBank?.bankId}</b></div>
                                       </div>
                                    </div>
                                 </td>
                              </tr>
                           )}

                           {/* Signatures block */}
                           <tr className="ts-signature-row">
                              <td colSpan="2" className="ts-sig-col">
                                 <div className="ts-sig-title fw-bold">Người lập</div>
                                 <input
                                    type="text"
                                    className="ts-sig-input"
                                    value={formData.nguoilap}
                                    onChange={(e) => handleInputChange('nguoilap', e.target.value)}
                                 />
                              </td>
                              <td colSpan="2" className="ts-sig-col">
                                 <div className="ts-sig-title fw-bold">Người nhận lương</div>
                                 <input
                                    type="text"
                                    className="ts-sig-input"
                                    value={formData.nguoiduyet}
                                    onChange={(e) => handleInputChange('nguoiduyet', e.target.value)}
                                 />
                              </td>
                           </tr>

                        </tbody>
                     </table>

                  </div>
               </div>

            </div>

         </div>

         {/* Confirm Save Modal Portaled to Document Body */}
         {confirmSaveModal && createPortal(
            <div className="ts-modal-overlay" onClick={() => setConfirmSaveModal(false)}>
               <div className="ts-modal-card ts-confirm-save-modal" onClick={(e) => e.stopPropagation()}>
                  <button
                     type="button"
                     className="ts-confirm-close"
                     aria-label="Đóng"
                     onClick={() => setConfirmSaveModal(false)}
                  >
                     <X size={20} />
                  </button>
                  <div className="ts-confirm-icon-wrap">
                     <AlertCircle size={36} color="#f59e0b" />
                  </div>
                  <h3 className="ts-confirm-title">
                     Bạn có chắc chắn lưu
                     <br />
                     phiếu lương <span className="ts-confirm-month-pill">Tháng {monthStr}</span> không?
                  </h3>
                  <p className="ts-confirm-subtitle">Vui lòng kiểm tra lại tháng lương trước khi lưu.</p>
                  <div className="ts-confirm-actions">
                     <button
                        type="button"
                        className="ts-btn-confirm-cancel"
                        onClick={() => setConfirmSaveModal(false)}
                     >
                        Hủy
                     </button>
                     <button
                        type="button"
                        className="ts-btn-confirm-ok"
                        onClick={() => {
                           setConfirmSaveModal(false);
                           handleSaveToFinance();
                        }}
                     >
                        <Check size={18} /> Đồng ý
                     </button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* Success Modal Portaled to Document Body */}
         {successModal.isOpen && createPortal(
            <div className="ts-modal-overlay">
               <div className="ts-modal-card">
                  <CheckCircle size={48} color="#10b981" />
                  <h3>Lưu Phiếu Lương Thành Công!</h3>
                  <p>{successModal.message}</p>
                  <div className="ts-modal-actions">
                     <button className="ts-btn-secondary" onClick={() => setSuccessModal({ isOpen: false, message: '', recordId: '' })}>
                        Tiếp tục nhập NV khác
                     </button>
                     <button className="ts-btn-primary" onClick={navigateToSalaryApproval}>
                        Tới QL phiếu lương duyệt chi <ArrowRight size={16} />
                     </button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* Warning Modal Portaled to Document Body */}
         {warningModal.isOpen && createPortal(
            <div className="ts-modal-overlay">
               <div className="ts-modal-card">
                  <AlertCircle size={48} color="#f59e0b" />
                  <h3>{warningModal.title}</h3>
                  <p>{warningModal.message}</p>
                  <div className="ts-modal-actions">
                     <button className="ts-btn-primary" onClick={() => setWarningModal({ isOpen: false, title: '', message: '' })}>
                        Đóng
                     </button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* Printable Template (A4/A5) Portaled to Document Body */}
         {createPortal(
            <>
               <style>{printSize === 'a5'
                  ? '@page { size: A5 portrait; margin: 8mm; }'
                  : '@page { size: A4 portrait; margin: 15mm; }'}</style>
               <div className={`print-pay-slip-a4 ${printSize === 'a5' ? 'print-mode-a5' : 'print-mode-a4'}`}>
               <div className="p-header">
                  <h3>{(schoolName || 'TRƯỜNG MẦM NON').toUpperCase()}</h3>
                  <p>BẢNG PHIẾU LƯƠNG NHÂN VIÊN - THÁNG {monthStr}</p>
               </div>

               <table className="p-table">
                  <tbody>
                     <tr>
                        <td className="fw-bold">Họ và tên:</td>
                        <td><b>{formData.tennv}</b></td>
                     </tr>
                     <tr>
                        <td className="fw-bold">Chức vụ:</td>
                        <td>{formData.chucvu}</td>
                     </tr>
                     <tr>
                        <td className="fw-bold">Ngày công:</td>
                        <td>{formData.ngaycong !== '' && formData.ngaycong !== undefined && formData.ngaycong !== null ? formData.ngaycong : '—'}</td>
                     </tr>
                     <tr>
                        <td className="fw-bold">Ngày nghỉ phép:</td>
                        <td>{formData.ngaynghiphep !== '' && formData.ngaynghiphep !== undefined && formData.ngaynghiphep !== null ? formData.ngaynghiphep : '—'}</td>
                     </tr>
                     <tr className="p-section-header">
                        <td colSpan="2">KHOẢN THU NHẬP</td>
                     </tr>
                     {pCur(formData.luongcoban) > 0 && <tr><td>LƯƠNG CƠ BẢN</td><td className="text-right">{fCur(formData.luongcoban)} ₫</td></tr>}
                     {pCur(formData.chuyencan) > 0 && <tr><td>CHUYÊN CẦN</td><td className="text-right">{fCur(formData.chuyencan)} ₫</td></tr>}
                     {pCur(formData.phucap_bhxh) > 0 && <tr><td>PHỤ CẤP BHXH/BHYT/BHTN</td><td className="text-right">{fCur(formData.phucap_bhxh)} ₫</td></tr>}
                     {pCur(formData.phucap_trachnhiem) > 0 && <tr><td>PHỤ CẤP TRÁCH NHIỆM</td><td className="text-right">{fCur(formData.phucap_trachnhiem)} ₫</td></tr>}
                     {pCur(formData.phucap_kidscamp) > 0 && <tr><td>PHỤ CẤP KIDS CAMP</td><td className="text-right">{fCur(formData.phucap_kidscamp)} ₫</td></tr>}
                     {pCur(formData.phucap_dilai) > 0 && <tr><td>PHỤ CẤP ĐI LẠI</td><td className="text-right">{fCur(formData.phucap_dilai)} ₫</td></tr>}
                     {pCur(formData.phucap_chuyenmon) > 0 && <tr><td>PHỤ CẤP CHUYÊN MÔN</td><td className="text-right">{fCur(formData.phucap_chuyenmon)} ₫</td></tr>}
                     {/* Các phụ cấp khác tự nhập */}
                     {customAllowances.filter(item => pCur(item.sotien) > 0).map((item, idx) => (
                        <tr key={`print-pc-${idx}`}>
                           <td>{(item.ten || 'PHỤ CẤP KHÁC').toUpperCase()}</td>
                           <td className="text-right">{fCur(item.sotien)} ₫</td>
                        </tr>
                     ))}
                     {pCur(formData.thuongle) > 0 && <tr><td>THƯỞNG LỄ/TẾT</td><td className="text-right">{fCur(formData.thuongle)} ₫</td></tr>}
                     {pCur(formData.tangluong) > 0 && <tr><td>TĂNG LƯƠNG</td><td className="text-right">{fCur(formData.tangluong)} ₫</td></tr>}

                     <tr className="p-total-row"><td>TỔNG THU NHẬP</td><td className="text-right fw-bold">{fCur(tongThuNhap)} ₫</td></tr>

                     {tongKhauTru > 0 && (
                        <>
                           <tr className="p-section-header">
                              <td colSpan="2">KHOẢN KHẤU TRỪ</td>
                           </tr>
                           {pCur(formData.khautru_bhxh) > 0 && <tr><td>KHẤU TRỪ BHXH/BHYT/BHTN</td><td className="text-right">{fCur(formData.khautru_bhxh)} ₫</td></tr>}
                           {pCur(formData.tamung) > 0 && <tr><td>Tạm ứng</td><td className="text-right">{fCur(formData.tamung)} ₫</td></tr>}
                           {pCur(formData.khautru_khac) > 0 && <tr><td>Khấu trừ khác</td><td className="text-right">{fCur(formData.khautru_khac)} ₫</td></tr>}
                           {/* Các khoản khấu trừ khác tự nhập */}
                           {customDeductions.filter(item => pCur(item.sotien) > 0).map((item, idx) => (
                              <tr key={`print-kt-${idx}`}>
                                 <td>{(item.ten || 'KHẤU TRỪ KHÁC').toUpperCase()}</td>
                                 <td className="text-right">{fCur(item.sotien)} ₫</td>
                              </tr>
                           ))}
                           <tr className="p-total-row"><td>TỔNG KHẤU TRỪ</td><td className="text-right fw-bold">{fCur(tongKhauTru)} ₫</td></tr>
                        </>
                     )}
                     <tr className="p-net-row">
                        <td className="fw-bold fs-lg">THỰC NHẬN</td>
                        <td className="text-right fw-bold fs-lg">{fCur(thucNhan)} VNĐ</td>
                     </tr>
                     <tr>
                        <td className="fw-bold">Bằng chữ:</td>
                        <td className="fst-italic">{bangChuText}</td>
                     </tr>
                     <tr>
                        <td className="fw-bold" style={{ verticalAlign: 'top' }}>Ghi chú:</td>
                        <td style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                           {formData.ghichu && formData.ghichu.trim() ? formData.ghichu : 'Không có'}
                        </td>
                     </tr>
                  </tbody>
               </table>

               {employeeQRUrl && (
                  <div className="p-emp-qr">
                     <img className="p-emp-qr-img" src={employeeQRUrl} alt="Mã QR tài khoản nhân viên" />
                     <div className="p-emp-qr-info">
                        <div className="fw-bold">QUÉT MÃ QR ĐỂ CHUYỂN KHOẢN LƯƠNG</div>
                        <div>STK: <b>{employeeBank?.accNo}</b> - Ngân hàng (BIN): <b>{employeeBank?.bankId}</b></div>
                     </div>
                  </div>
               )}

               <div className="p-footer">
                  <div className="p-sig">
                     <p className="fw-bold">Người lập</p>
                     <br /><br /><br />
                     <p><b>{formData.nguoilap}</b></p>
                  </div>
                  <div className="p-sig">
                     <p className="fw-bold">Người nhận lương</p>
                     <br /><br /><br />
                     <p><b>{formData.tennv}</b></p>
                  </div>
               </div>
               </div>
            </>,
            document.body
         )}

      </div>
   );
}
