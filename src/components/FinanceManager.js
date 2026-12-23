import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useConfig } from '../ConfigContext';
import { createPortal } from 'react-dom';
import { supabase, baseSupabase, generateId, insertLog, SUPABASE_SCHEMA } from '../supabase';
import {
   Search, Plus, TrendingDown, Users, Package, ShoppingCart,
   Activity, GraduationCap, DownloadCloud, Trash2, CheckCircle2, X,
   Printer, History, Clock, Edit2, Calendar, Banknote, Eye,
   FileCheck2, Settings, ExternalLink, RefreshCw, AlertCircle
} from 'lucide-react';

import * as XLSX from 'xlsx';
import { toPng } from 'html-to-image';
import { uploadToR2 } from '../utils/cloudflareR2';
import { compressImage } from '../utils/imageUtils';
import { getMatBaoConfig, saveMatBaoConfig, resetMatBaoConfig, getMatBaoTemplates, getMatBaoInvoices } from '../utils/matbaoService';
import MatbaoInvoiceModal from './MatbaoInvoiceModal';
import { generateVietQRUrl, generateEmployeeBankQRUrl, parseEmployeeBankAccount } from '../utils/qrHelper';
import { fetchImageAsBase64 } from '../utils/qrImage';
import './FinanceManager.css';

const pCur = (val) => {
   if (val === undefined || val === null || val === '') return 0;
   const sVal = String(val).replace(/,/g, '');
   if (sVal === '-') return 0;
   const parsed = parseInt(sVal, 10);
   return isNaN(parsed) ? 0 : parsed;
};
// Đọc số tiền người dùng nhập tự do: bỏ mọi ký tự không phải chữ số (dấu chấm, phẩy, khoảng trắng...)
const pCurInput = (val) => {
   if (val === undefined || val === null) return 0;
   const cleaned = String(val).replace(/[^\d-]/g, '');
   if (cleaned === '' || cleaned === '-') return 0;
   const parsed = parseInt(cleaned, 10);
   return isNaN(parsed) ? 0 : parsed;
};
const fCur = (val) => {
   if (val === undefined || val === null || val === '') return '0';
   const sVal = String(val).replace(/,/g, '');
   if (sVal === '-') return '-';
   const parsed = parseInt(sVal, 10);
   return isNaN(parsed) ? '0' : parsed.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};
const isDeleted = (item) => {
   if (!item) return false;
   if (typeof item.daxoa === 'string') return item.daxoa?.toLowerCase() === 'đã xóa';
   if (item.daxoa === true) return true;
   if (typeof item.trangthai === 'string') return item.trangthai?.toLowerCase() === 'đã xóa';
   return false;
};
const safeParse = (arr) => (arr || []).filter(item => !isDeleted(item));
const normalizeTuitionPeriod = (value) => (
   String(value || '')
      .split(',')
      .map(part => part.trim())
      .filter(Boolean)
      .sort()
      .join('|')
);
const buildTuitionMatchKey = (item) => {
   if (!item) return '';
   const mahv = String(item.mahv || '').trim().toLowerCase();
   const period = normalizeTuitionPeriod(item.thoiluong);
   const startDate = String(item.ngaybatdau || '').slice(0, 10);
   const endDate = String(item.ngayketthuc || '').slice(0, 10);
   return [mahv, period || `${startDate}_${endDate}`].join('::');
};
const formatLocalDate = (dateObj) => {
   if (!dateObj) return '';
   return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
};
const createLocalDateTime = (dateObj = new Date()) => {
   if (!dateObj) return '';
   return `${formatLocalDate(dateObj)}T${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}:${String(dateObj.getSeconds()).padStart(2, '0')}`;
};

// Moved inside component to use config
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
   if (number < 0) return 'Âm ' + READ_NUMBER_VN(-number);

   let result = '';
   let unitPos = 0;
   let n = Math.floor(number);
   do {
      let group = n % 1000;
      n = Math.floor(n / 1000);
      if (group > 0 || (unitPos === 0 && n === 0)) {
         let str = readGroup(group, n > 0);
         if (str) {
            result = str + ' ' + units[unitPos] + ' ' + result;
         }
      }
      unitPos++;
   } while (n > 0);

   result = result.replace(/\s+/g, ' ').trim() + ' đồng';
   return result.charAt(0).toUpperCase() + result.slice(1);
};


const dataUrlToBlob = (dataUrl) => {
   const [meta, base64] = dataUrl.split(',');
   const mime = meta.match(/data:(.*?);base64/)?.[1] || 'image/png';
   const binary = atob(base64);
   const bytes = new Uint8Array(binary.length);
   for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
   return new Blob([bytes], { type: mime });
};
const sanitizeFileSegment = (value, fallback = 'file') => {
   const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s/g, '_').replace(/[^A-Za-z0-9._-]/g, '');
   return normalized || fallback;
};
const buildStoredImageKey = (folder, studentId, recordId, extension = 'jpg') => {
   const safeFolder = sanitizeFileSegment(folder, 'exports');
   const safeStudentId = sanitizeFileSegment(studentId, 'student');
   const safeRecordId = sanitizeFileSegment(recordId, 'record');
   const safeExtension = sanitizeFileSegment(extension, 'jpg').replace(/^\.+/, '') || 'jpg';
   return `${SUPABASE_SCHEMA}/${safeFolder}/${safeStudentId}/${Date.now()}_${safeRecordId}.${safeExtension}`;
};
const uploadGeneratedImage = async (file, storedImageKey, currentConfig) => {
   if (currentConfig?.r2_endpoint && currentConfig?.r2_access_key_id && currentConfig?.r2_secret_access_key && currentConfig?.r2_bucket_name) {
      try {
         const uploadedUrl = await uploadToR2(file, currentConfig.r2_endpoint, currentConfig.r2_access_key_id, currentConfig.r2_secret_access_key, currentConfig.r2_bucket_name, currentConfig.r2_public_url, { key: storedImageKey });
         if (uploadedUrl) return uploadedUrl;
      } catch (err) {
         console.warn('R2 upload failed, falling back to Supabase Storage:', err);
      }
   }
   const { error: upErr } = await supabase.storage.from('assets').upload(storedImageKey, file, { upsert: true, contentType: file.type || 'image/jpeg', cacheControl: '3600' });
   if (upErr) throw upErr;
   const { data: { publicUrl } } = supabase.storage.from('assets').getPublicUrl(storedImageKey);
   if (!publicUrl) throw new Error('Lỗi Supabase Storage.');
   return publicUrl;
};
const updateGeneratedImageUrl = async (tableName, studentId, recordId, imageUrl) => {
   for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await supabase.from(tableName).update({ image_url: imageUrl }).eq('mahv', studentId).eq('mahd', recordId);
      if (!error) return;
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
   }
};

export default function FinanceManager({ activeSubTab, setActiveSubTab, currentUser }) {
   const { config, getTienAnConfig } = useConfig();

   const [downloadingInvoice, setDownloadingInvoice] = useState(null);
   const [downloadingNotice, setDownloadingNotice] = useState(null);
   const [previewImg, setPreviewImg] = useState(null);
   const configRef = React.useRef(config);
   configRef.current = config;
   const invoiceExportLockRef = React.useRef(null);
   const noticeExportLockRef = React.useRef(null);

   const walletsConfigForQR = useMemo(() => (config ? [
      { name: config.vi1?.name || '', bankId: config.vi1?.bankId || '', accNo: config.vi1?.accNo || '', accName: config.vi1?.accName || '' },
      { name: config.vi2?.name || '', bankId: config.vi2?.bankId || '', accNo: config.vi2?.accNo || '', accName: config.vi2?.accName || '' },
      { name: config.vi3?.name || '', bankId: config.vi3?.bankId || '', accNo: config.vi3?.accNo || '', accName: config.vi3?.accName || '' },
      { name: config.vi4?.name || '', bankId: config.vi4?.bankId || '', accNo: config.vi4?.accNo || '', accName: config.vi4?.accName || '' }
   ].filter(w => w.name.trim() !== '') : []), [config]);

   const getNoticeQRUrl = (notice) => {
      if (!walletsConfigForQR || !notice.hinhthuc) return null;
      const hinhThucTrim = String(notice.hinhthuc).trim();
      const matchedWallet = walletsConfigForQR.find(w => String(w.name).trim() === hinhThucTrim);
      if (matchedWallet && matchedWallet.bankId && matchedWallet.accNo) {
         return generateVietQRUrl({
            bankId: matchedWallet.bankId,
            accNo: matchedWallet.accNo,
            accName: matchedWallet.accName || '',
            amount: notice.tongcong || '0',
            template: config?.qr_template,
            data: notice,
            cacheBust: true
         });
      }
      return null;
   };

   useEffect(() => {
      if (downloadingNotice) {
         if (noticeExportLockRef.current === downloadingNotice.mahd) return;
         noticeExportLockRef.current = downloadingNotice.mahd;
         const processPng = async () => {
            try {
               await new Promise(r => setTimeout(r, 1500));
               const node = document.getElementById('download-notice-node-fm');
               if (node) {
                  node.style.position = 'fixed';
                  node.style.top = '0';
                  node.style.left = '0';
                  node.style.zIndex = '9999';
                  node.style.opacity = '1';
                  node.style.visibility = 'visible';

                  const qrImg = node.querySelector('img[data-role="notice-qr"]');
                  if (qrImg && downloadingNotice.qrUrl) {
                     try {
                        const qrDataUrl = await fetchImageAsBase64(downloadingNotice.qrUrl);
                        // Gán data URL trực tiếp — không còn CORS, không còn cache
                        qrImg.removeAttribute('crossorigin');
                        qrImg.src = qrDataUrl;
                     } catch (fetchErr) {
                        console.warn('QR fetch failed, fallback to src:', fetchErr);
                        qrImg.src = downloadingNotice.qrUrl;
                     }
                  }

                  const images = node.querySelectorAll('img');
                  await Promise.all(Array.from(images).map(img => {
                     if (img.complete) return Promise.resolve();
                     return new Promise(res => { img.onload = res; img.onerror = res; setTimeout(res, 3000); });
                  }));
                  await new Promise(requestAnimationFrame);
                  await new Promise(r => setTimeout(r, 500));
                  const dataUrl = await toPng(node, { cacheBust: true, backgroundColor: '#ffffff' });
                  node.style.position = 'static';
                  node.style.opacity = '0.01';
                  if (window.innerWidth <= 991) {
                     setPreviewImg(dataUrl);
                  } else {
                     const link = document.createElement('a');
                     link.download = `ThongBao_${sanitizeFileSegment(downloadingNotice.tenhv, 'Student')}_${downloadingNotice.mahd}.png`;
                     link.href = dataUrl;
                     document.body.appendChild(link);
                     link.click();
                     document.body.removeChild(link);
                  }
                  try {
                     const fileName = `ThongBao_${sanitizeFileSegment(downloadingNotice.tenhv, 'Student')}_${downloadingNotice.mahd}.png`;
                     const blob = dataUrlToBlob(dataUrl);
                     const pngFile = new File([blob], fileName, { type: 'image/png' });
                     const file = await compressImage(pngFile, 150);
                     const storedImageKey = buildStoredImageKey('notice-images', downloadingNotice.mahv, downloadingNotice.mahd, file.name.split('.').pop() || 'jpg');
                     const imageUrl = await uploadGeneratedImage(file, storedImageKey, configRef.current);
                     await updateGeneratedImageUrl('tbl_thongbao', downloadingNotice.mahv, downloadingNotice.mahd, imageUrl);
                  } catch (err) { console.error('Lỗi upload PNG thông báo:', err); }
               }
            } catch (err) { console.error('Lỗi xuất PNG thông báo:', err); }
            finally {
               if (noticeExportLockRef.current === downloadingNotice.mahd) noticeExportLockRef.current = null;
               setDownloadingNotice(null);
            }
         };
         processPng();
      }
   }, [downloadingNotice]);

   const triggerDownloadNotice = (r) => {
      const studentName = hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || r.tenhv || '';
      const phuthuStr = typeof r.phuthu === 'string' ? r.phuthu : JSON.stringify(r.phuthu || []);
      let parsedPt = [];
      try { parsedPt = JSON.parse(phuthuStr); } catch (e) { }

      const noticeObj = {
         mahd: r.mahd, mahv: r.mahv, ngaylap: r.ngaylap,
         tenhv: studentName, sdt: hvMap[r.mahv]?.sdt || r.sdt || '',
         tenlop: r.tenlop, ngaybatdau: r.ngaybatdau, ngayketthuc: r.ngayketthuc,
         hocphi: fCur(r.hocphi), giamhocphi: fCur(r.giamhocphi), sobuoihoc: r.sobuoihoc,
         tongcong: fCur(r.tongcong), conno: fCur(r.conno || r.tongcong), nocu: fCur(r.nocu || 0),
         hinhthuc: r.hinhthuc, ghichu: r.ghichu,
         nhanvien: nvMap[r.manv] || r.nhanvien || r.manv || 'Thu Ngân',
         thoiluong: r.thoiluong, phuthu: parsedPt,
         actualMealRefund: fCur(r.trutienan || 0), actualTuitionRefund: fCur(r.tiennghiphep || 0), ngoaiKhoaDeduction: fCur(r.trutiendangoai || 0),
      };
      noticeObj.qrUrl = getNoticeQRUrl(noticeObj);
      setDownloadingNotice(noticeObj);
   };

   useEffect(() => {
      if (downloadingInvoice) {
         if (invoiceExportLockRef.current === downloadingInvoice.mahd) return;
         invoiceExportLockRef.current = downloadingInvoice.mahd;
         const processPng = async () => {
            try {
               await new Promise(r => setTimeout(r, 1500));
               const node = document.getElementById('download-invoice-node');
               if (node) {
                  node.style.position = 'fixed';
                  node.style.top = '0';
                  node.style.left = '0';
                  node.style.zIndex = '9999';
                  node.style.opacity = '1';
                  node.style.visibility = 'visible';
                  const images = node.querySelectorAll('img');
                  await Promise.all(Array.from(images).map(img => {
                     if (img.complete) return Promise.resolve();
                     return new Promise(res => { img.onload = res; img.onerror = res; setTimeout(res, 3000); });
                  }));
                  await new Promise(requestAnimationFrame);
                  await new Promise(r => setTimeout(r, 500));
                  const dataUrl = await toPng(node, { cacheBust: true, backgroundColor: '#ffffff' });
                  node.style.position = 'static';
                  node.style.opacity = '0.01';
                  if (window.innerWidth <= 991) {
                     setPreviewImg(dataUrl);
                  } else {
                     const link = document.createElement('a');
                     link.download = `HoaDon_${sanitizeFileSegment(downloadingInvoice.tenhv, 'Student')}_${downloadingInvoice.mahd}.png`;
                     link.href = dataUrl;
                     document.body.appendChild(link);
                     link.click();
                     document.body.removeChild(link);
                  }
                  try {
                     const fileName = `HoaDon_${sanitizeFileSegment(downloadingInvoice.tenhv, 'Student')}_${downloadingInvoice.mahd}.png`;
                     const blob = dataUrlToBlob(dataUrl);
                     const pngFile = new File([blob], fileName, { type: 'image/png' });
                     const file = await compressImage(pngFile, 150);
                     const storedImageKey = buildStoredImageKey('invoice-images', downloadingInvoice.mahv, downloadingInvoice.mahd, file.name.split('.').pop() || 'jpg');
                     const imageUrl = await uploadGeneratedImage(file, storedImageKey, configRef.current);
                     await updateGeneratedImageUrl('tbl_hd', downloadingInvoice.mahv, downloadingInvoice.mahd, imageUrl);
                  } catch (err) { console.error('Lỗi upload PNG:', err); }
               }
            } catch (err) { console.error('Lỗi xuất PNG:', err); }
            finally {
               if (invoiceExportLockRef.current === downloadingInvoice.mahd) invoiceExportLockRef.current = null;
               setDownloadingInvoice(null);
            }
         };
         processPng();
      }
   }, [downloadingInvoice]);

   const triggerDownloadInvoice = (r) => {
      const studentName = hvMap[r.mahv]?.tenhv || (typeof r.mahv === 'object' ? r.mahv?.tenhv : '') || r.tenhv || '';
      const phone = hvMap[r.mahv]?.sdt || (typeof r.mahv === 'object' ? r.mahv?.sdt : '') || r.sdt || '';
      const phuthuStr = typeof r.phuthu === 'string' ? r.phuthu : JSON.stringify(r.phuthu || []);
      let parsedPt = [];
      try { parsedPt = JSON.parse(phuthuStr); } catch (e) { }

      const mealRefund = pCur(r.trutienan);
      const tuitionRefund = pCur(r.tiennghiphep);
      const ngoaiKhoaRefund = pCur(r.trutiendangoai);
      const hasDeduction = mealRefund > 0 || tuitionRefund > 0 || ngoaiKhoaRefund > 0;

      setDownloadingInvoice({
         mahd: r.mahd, mahv: r.mahv, ngaylap: r.ngaylap,
         tenhv: studentName, sdt: phone,
         tenlop: r.tenlop, ngaybatdau: r.ngaybatdau, ngayketthuc: r.ngayketthuc,
         hocphi: fCur(r.hocphi), giamhocphi: fCur(r.giamhocphi), sobuoihoc: r.sobuoihoc,
         tongcong: fCur(r.tongcong), dadong: fCur(r.dadong), conno: fCur(r.conno), nocu: '0',
         hinhthuc: r.hinhthuc, ghichu: r.ghichu,
         nhanvien: nvMap[r.manv] || r.nhanvien || r.manv || 'Thu Ngân',
         thoiluong: r.thoiluong, phuthu: parsedPt,
         actualMealRefund: mealRefund,
         actualTuitionRefund: tuitionRefund,
         ngoaiKhoaDeduction: ngoaiKhoaRefund,
         deductionSum: mealRefund + tuitionRefund + ngoaiKhoaRefund,
         hasDeduction: hasDeduction
      });
   };

   const walletsConfig = useMemo(() => (config ? [
      { id: 'vi1', name: config.vi1?.name || '' },
      { id: 'vi2', name: config.vi2?.name || '' },
      { id: 'vi3', name: config.vi3?.name || '' },
      { id: 'vi4', name: config.vi4?.name || '' }
   ].filter(w => w.name.trim() !== '') : []), [config]);
   const [data, setData] = useState([]);
   const [loading, setLoading] = useState(false);
   const [searchTerm, setSearchTerm] = useState('');

   const [dateFilter, setDateFilter] = useState('this_month');
   const [customDateRange, setCustomDateRange] = useState({ start: '', end: '' });
   const [activeDateRangeStr, setActiveDateRangeStr] = useState('');
   const [hinhThucFilter, setHinhThucFilter] = useState('');
   const [loaiPhieuFilter, setLoaiPhieuFilter] = useState('');
   const [stats, setStats] = useState({
      phieuChi: 0, chiLuong: 0, nhapKho: 0, thuHocPhi: 0, thuBanHang: 0, thuKhac: 0, doanhThuDuKien: 0
   });

   const [balanceModal, setBalanceModal] = useState(false);
   const [canDoiModal, setCanDoiModal] = useState(false);
   const [balanceData, setBalanceData] = useState({ vi1: '', vi2: '', vi3: '', vi4: '' });
   const [canDoiData, setCanDoiData] = useState({ vi1: '', vi2: '', vi3: '', vi4: '', noidung: 'Cân đối dòng tiền định kỳ' });
   const [initialBalances, setInitialBalances] = useState({ ngaylap: null, vi1: 0, vi2: 0, vi3: 0, vi4: 0 });
   const [currentBalances, setCurrentBalances] = useState({ vi1: 0, vi2: 0, vi3: 0, vi4: 0 });

   const [addPhieuModal, setAddPhieuModal] = useState({ isOpen: false, type: 'Chi' });
   const [phieuData, setPhieuData] = useState({
      hangmucchi: '',
      nguoinhan: '',
      mota: '',
      chiphi: '',
      manv: '',
      hinhthuc: walletsConfig[0]?.name || 'Tiền mặt'
   });

   const [printReceipt, setPrintReceipt] = useState(null);
   const [printLuong, setPrintLuong] = useState(null);
   const [printHoaDon, setPrintHoaDon] = useState(null);
   const [printBill, setPrintBill] = useState(null);
   const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: '', message: '', actionType: '', payload: null });
   const [deletePassword, setDeletePassword] = useState('');
   const [editInvoiceModal, setEditInvoiceModal] = useState({ isOpen: false, data: null, password: '' });
   const [editBillModal, setEditBillModal] = useState({ isOpen: false, data: null, password: '' });
   const [editPhieuModal, setEditPhieuModal] = useState({ isOpen: false, data: null, password: '' });
   const [approveSalaryModal, setApproveSalaryModal] = useState({ isOpen: false, item: null, wallet: '' });
   const [editSalaryModal, setEditSalaryModal] = useState({ isOpen: false, item: null, thang: '', thucnhan: '', hinhthuc: '' });
   const [viewSalarySlipModal, setViewSalarySlipModal] = useState({ isOpen: false, item: null });

   // MatBao E-Invoice State
   const [matbaoModal, setMatbaoModal] = useState({
      isOpen: false,
      data: null
   });
   const [matbaoTemplates, setMatbaoTemplates] = useState([]);
   const [exportingMatBaoExcel, setExportingMatBaoExcel] = useState(false);
   const [matbaoConfigModal, setMatbaoConfigModal] = useState({
      isOpen: false,
      data: getMatBaoConfig()
   });

   const [sortConfig, setSortConfig] = useState({ key: '', direction: '' });

   // Batch Import
   const [productList, setProductList] = useState([]);
   const [isBatchImportOpen, setIsBatchImportOpen] = useState(false);
   const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
   const [historyData, setHistoryData] = useState([]);
   const [batchImportData, setBatchImportData] = useState({
      nhacungcap: '',
      hinhthuc: walletsConfig[0]?.name || 'Tiền mặt',
      manv: '',
      rows: []
   });

   const parseNoidung = (nd) => {
      if (!nd || typeof nd !== 'string') return { headers: [], rows: [] };

      try {
         const obj = JSON.parse(nd);
         if (Array.isArray(obj) && obj.length > 0) {
            const headers = Object.keys(obj[0]);
            const rows = obj.map(o => headers.map(h => o[h] || ''));
            return { headers, rows };
         }
         if (Array.isArray(obj) && obj.length === 0) return { headers: [], rows: [] };
      } catch (e) { }

      const lines = nd.split(/\r\n|\n|\r/).filter(l => l.trim() !== '');
      if (lines.length === 0) return { headers: [], rows: [] };

      const splitCsvLine = (str) => {
         const arr = [];
         let quote = false;
         let col = '';
         for (let i = 0; i < str.length; i++) {
            let c = str[i];
            if (c === '"' && str[i + 1] === '"') { col += '"'; i++; }
            else if (c === '"') { quote = !quote; }
            else if (c === ',' && !quote) { arr.push(col.trim()); col = ''; }
            else { col += c; }
         }
         arr.push(col.trim());
         return arr;
      };

      const headers = splitCsvLine(lines[0]);
      const rows = [];
      for (let i = 1; i < lines.length; i++) {
         const cells = splitCsvLine(lines[i]);
         while (cells.length < headers.length) cells.push("");
         if (cells.length > headers.length) cells.splice(headers.length);
         rows.push(cells);
      }
      return { headers, rows };
   };

   const fetchBalances = useCallback(async () => {
      const { data } = await supabase.from('tbl_tiendauky').select('*').order('ngaylap', { ascending: false }).limit(1);

      let init = { id: null, ngaylap: null, vi1: 0, vi2: 0, vi3: 0, vi4: 0 };
      if (data && data.length > 0) {
         init = {
            id: data[0].id,
            ngaylap: data[0].ngaylap,
            vi1: pCur(data[0].vi1),
            vi2: pCur(data[0].vi2),
            vi3: pCur(data[0].vi3),
            vi4: pCur(data[0].vi4)
         };
      }
      setInitialBalances(init);

      let pChiQ = supabase.from('tbl_phieuchi').select('*');
      let pKhoQ = supabase.from('tbl_nhapkho').select('*');
      let pHdQ = supabase.from('tbl_hd').select('*');
      let pBillQ = supabase.from('tbl_billhanghoa').select('*');
      let pLuongQ = supabase.from('tbl_luong').select('*');

      if (init.ngaylap) {
         pChiQ = pChiQ.gte('ngaylap', init.ngaylap);
         pKhoQ = pKhoQ.gte('ngaynhap', init.ngaylap);
         pHdQ = pHdQ.gte('ngaylap', init.ngaylap);
         pBillQ = pBillQ.gte('ngaylap', init.ngaylap);
      }

      const [resChi, resKho, resHd, resBill, resLuong] = await Promise.all([pChiQ, pKhoQ, pHdQ, pBillQ, pLuongQ]);

      let netVi = { vi1: 0, vi2: 0, vi3: 0, vi4: 0 };
      const addFlow = (hinhthuc, amount, isIncome) => {
         let val = isIncome ? amount : -amount;
         if (!amount) return;
         const hName = (hinhthuc || 'Tiền mặt').trim().toLowerCase();
         let matchedVi = walletsConfig.find(w => {
            const wName = (w.name || '').trim().toLowerCase();
            return wName === hName || hName.includes(wName) || wName.includes(hName);
         });
         if (!matchedVi && walletsConfig.length > 0) {
            if (hName.includes('tiền mặt') || hName.includes('mặt') || hName === 'tm') {
               matchedVi = walletsConfig.find(w => (w.name || '').toLowerCase().includes('tiền mặt')) || walletsConfig[0];
            } else {
               matchedVi = walletsConfig[0];
            }
         }
         if (matchedVi) {
            netVi[matchedVi.id] += val;
         }
      };

      safeParse(resChi.data).forEach(c => addFlow(c.hinhthuc, pCur(c.chiphi), c.loaiphieu === 'Thu'));
      safeParse(resKho.data).forEach(c => addFlow(c.hinhthuc, pCur(c.thanhtien), false));
      safeParse(resHd.data).forEach(c => addFlow(c.hinhthuc, pCur(c.dadong), true));
      safeParse(resBill.data).forEach(c => addFlow(c.hinhthuc, pCur(c.tongcong), true));

      // Trừ các khoản chi lương đã chi / đã duyệt từ tbl_luong
      safeParse(resLuong?.data)
         .filter(l => {
            const isPaid = l.trangthai === 'Đã chi' || l.trangthai === 'Đã duyệt';
            if (!isPaid) return false;
            if (init.ngaylap) {
               const luongDate = l.ngayduyet || l.ngaylap;
               if (luongDate && new Date(luongDate) < new Date(init.ngaylap)) {
                  return false;
               }
            }
            return true;
         })
         .forEach(l => addFlow(l.hinhthuc, pCur(l.thucnhan), false));

      setCurrentBalances({
         vi1: init.vi1 + netVi.vi1,
         vi2: init.vi2 + netVi.vi2,
         vi3: init.vi3 + netVi.vi3,
         vi4: init.vi4 + netVi.vi4
      });
   }, [walletsConfig]);

   useEffect(() => {
      fetchBalances();
   }, [fetchBalances]);

   const requestSort = (key) => {
      let direction = 'ascending';
      if (sortConfig.key === key && sortConfig.direction === 'ascending') {
         direction = 'descending';
      }
      setSortConfig({ key, direction });
   };

   const SortIcon = ({ columnKey }) => {
      return (
         <span style={{ fontSize: '0.8rem', marginLeft: '4px', opacity: sortConfig.key === columnKey ? 1 : 0.3, display: 'inline-block' }}>
            {sortConfig.key === columnKey && sortConfig.direction === 'descending' ? '▼' : '▲'}
         </span>
      );
   };

   const handlePrint = (record) => {
      setPrintReceipt(record);
      setTimeout(() => {
         window.print();
      }, 500);
   };

   const handlePrintLuong = (record) => {
      setPrintLuong(record);
      setTimeout(() => {
         window.print();
      }, 300);
   };

   const openEditSalaryModal = (record) => {
      setEditSalaryModal({
         isOpen: true,
         item: record,
         thang: record.thang || '',
         thucnhan: String(pCur(record.thucnhan)),
         hinhthuc: record.hinhthuc || (walletsConfig[0]?.name || 'Tiền mặt')
      });
   };

   const handleSaveSalaryEdit = async () => {
      const slip = editSalaryModal.item;
      if (!slip) return;

      const monthMatch = String(editSalaryModal.thang || '').trim().match(/^(\d{1,2})\s*[/.-]\s*(\d{4})$/);
      if (!monthMatch) {
         alert('Kỳ lương không hợp lệ. Vui lòng nhập theo dạng MM/YYYY (ví dụ: 10/2026).');
         return;
      }
      const month = parseInt(monthMatch[1], 10);
      const year = parseInt(monthMatch[2], 10);
      if (month < 1 || month > 12 || year < 2000) {
         alert('Kỳ lương không hợp lệ. Vui lòng nhập theo dạng MM/YYYY (ví dụ: 10/2026).');
         return;
      }

      if (!/\d/.test(String(editSalaryModal.thucnhan ?? ''))) {
         alert('Vui lòng nhập số tiền thực nhận.');
         return;
      }
      const newNet = pCurInput(editSalaryModal.thucnhan);
      if (newNet < 0) {
         alert('Số tiền thực nhận không hợp lệ.');
         return;
      }

      const thang = `${String(month).padStart(2, '0')}/${year}`;
      const targetWallet = editSalaryModal.hinhthuc || walletsConfig[0]?.name || 'Tiền mặt';
      const oldNet = pCur(slip.thucnhan);
      // Giữ cân đối trên phiếu: Tổng thu nhập - Tổng khấu trừ = Thực nhận
      const newTongThuNhap = pCur(slip.tongthunhap) + (newNet - oldNet);

      try {
         setLoading(true);
         const idField = slip.maphieuluong ? 'maphieuluong' : 'id';
         const idVal = slip.maphieuluong || slip.id;
         const payload = {
            thang,
            thucnhan: newNet,
            bangchu: READ_NUMBER_VN(newNet),
            hinhthuc: targetWallet,
            tongthunhap: newTongThuNhap
         };

         let res = await supabase.from('tbl_luong').update(payload).eq(idField, idVal);
         if (res.error && (res.error.message || '').toLowerCase().includes('schema cache')) {
            res = await baseSupabase.from('tbl_luong').update(payload).eq(idField, idVal);
         }
         if (res.error) throw res.error;

         await insertLog(`[SỬA PHIẾU LƯƠNG] Mã: ${idVal} | NV: ${slip.tennv} | Kỳ: ${thang} | Thực nhận: ${fCur(newNet)}đ | Hình thức: ${targetWallet}`);

         alert('Đã cập nhật phiếu lương thành công!');
         setEditSalaryModal({ isOpen: false, item: null, thang: '', thucnhan: '', hinhthuc: '' });
         fetchData();
         fetchBalances();
      } catch (err) {
         console.error('Lỗi cập nhật phiếu lương:', err);
         alert('Lỗi cập nhật phiếu lương: ' + (err.message || 'Lỗi không xác định'));
      } finally {
         setLoading(false);
      }
   };

   const handlePrintHoaDon = (record) => {
      const hv = hvMap[record.mahv] || {};
      const enriched = {
         ...record,
         tenhv: hv.tenhv,
         sdt: hv.sdt,
         nhanvien: nvMap[record.manv] || record.nhanvien || record.manv || '_'
      };
      setPrintHoaDon(enriched);

      setTimeout(() => {
         window.print();
      }, 500);
   };

   const handlePrintBill = (record) => {
      const hv = hvMap[record.mahv] || {};
      const enriched = {
         ...record,
         tenhv: hv.tenhv,
         sdt: hv.sdt,
         nhanvien: nvMap[record.manv] || record.nhanvien || record.manv || '_'
      };
      setPrintBill(enriched);

      setTimeout(() => {
         window.print();
      }, 500);
   };

   // MATBAO HDDT HANDLERS
   const handleOpenMatbaoModal = async (record) => {
      const mahv = String(record.mahv || '').trim();
      let hv = { ...(hvMap[mahv] || {}) };

      // Luôn lấy thông tin mới nhất (CCCD, địa chỉ, phụ huynh) từ hồ sơ học sinh
      if (mahv) {
         try {
            const { data: freshHv, error: hvErr } = await supabase
               .from('tbl_hv')
               .select('mahv, tenhv, sdtba, sdtme, sdt, hotenba, tenme, cccd, diachi')
               .eq('mahv', mahv)
               .maybeSingle();
            if (hvErr) throw hvErr;
            if (freshHv) {
               hv = { ...hv, ...freshHv, sdt: freshHv.sdtba || freshHv.sdtme || freshHv.sdt || hv.sdt };
            }
         } catch (err) {
            console.warn('Lỗi lấy thông tin học sinh từ tbl_hv:', err);
         }
      }

      const matbaoCfg = getMatBaoConfig(config);

      // 1. Tên hàng hóa học phí: "HỌC PHÍ THÁNG " + thời lượng đóng (viết hoa giống mẫu)
      let thoiluongStr = String(record.thoiluong || '').trim();
      let tenHocPhi = '';
      if (thoiluongStr) {
         const cleanThoiLuong = thoiluongStr.replace(/^tháng\s+/i, '').trim();
         tenHocPhi = `HỌC PHÍ THÁNG ${cleanThoiLuong}`.toUpperCase();
      } else {
         const refDate = record.ngaybatdau ? new Date(record.ngaybatdau) : (record.ngaylap ? new Date(record.ngaylap) : new Date());
         const mm = String(refDate.getMonth() + 1).padStart(2, '0');
         const yyyy = refDate.getFullYear();
         tenHocPhi = `HỌC PHÍ THÁNG ${mm}/${yyyy}`;
      }

      // Thống kê điểm danh lấy theo THÁNG TRƯỚC của tháng học phí
      // VD: phiếu thu học phí tháng 10/2026 -> đếm điểm danh tháng 09/2026
      const matchMonth = (record.thoiluong || '').match(/(\d{1,2})[\/\-](\d{4})/);
      let refYear;
      let refMonth;
      if (matchMonth) {
         refMonth = parseInt(matchMonth[1], 10);
         refYear = parseInt(matchMonth[2], 10);
      } else {
         const d = record.ngaybatdau ? new Date(record.ngaybatdau) : (record.ngaylap ? new Date(record.ngaylap) : new Date());
         refYear = d.getFullYear();
         refMonth = d.getMonth() + 1;
      }

      // Tháng mm/yyyy của phiếu thu, dùng chung cho tên hàng hóa học phí và tiền ăn
      const thangMmYyyy = `${String(refMonth).padStart(2, '0')}/${refYear}`;

      let statsMonth = refMonth - 1;
      let statsYear = refYear;
      if (statsMonth < 1) {
         statsMonth = 12;
         statsYear -= 1;
      }
      const lastD = new Date(statsYear, statsMonth, 0).getDate();
      const statsMm = String(statsMonth).padStart(2, '0');
      const statsStart = `${statsYear}-${statsMm}-01`;
      const statsEnd = `${statsYear}-${statsMm}-${String(lastD).padStart(2, '0')}`;

      // Đếm số ngày nghỉ phép trong tháng để trừ tiền ăn
      let soNgayNghi = 0;
      if (record.mahv && statsStart && statsEnd) {
         try {
            const { data: attList } = await supabase
               .from('tbl_diemdanh')
               .select('ngay, trangthai')
               .eq('mahv', record.mahv)
               .gte('ngay', statsStart)
               .lte('ngay', statsEnd);

            const daysSet = new Set();
            (attList || []).forEach(att => {
               const st = (att.trangthai || '').trim().toLowerCase();
               const isExcusedLeave = st === 'nghỉ phép' || st === 'nghiphep'
                  || st === 'vắng phép' || st === 'vangp';
               if (isExcusedLeave && !daysSet.has(att.ngay)) {
                  daysSet.add(att.ngay);
                  soNgayNghi++;
               }
            });
         } catch (e) {
            console.warn('Lỗi lấy điểm danh học sinh:', e);
         }
      }

      // Tiền ăn mặc định 910,000đ/tháng, mỗi ngày nghỉ phép trừ 35,000đ
      const DEFAULT_MONTHLY_MEAL = 910000;
      const configuredMealDeduction = Number(getTienAnConfig?.(record.hocphi)?.tru_nghi) || 0;
      const mealDeductionPerDay = configuredMealDeduction > 0 ? configuredMealDeduction : 35000;
      const donGiaTienAn = Math.max(0, DEFAULT_MONTHLY_MEAL - soNgayNghi * mealDeductionPerDay);
      // Học phí = tổng cộng phiếu thu - tiền ăn
      const tongPhieuThu = pCur(record.tongcong || record.dadong || record.hocphi);
      const donGiaHocPhi = Math.max(0, tongPhieuThu - donGiaTienAn);

      const items = [
         {
            id: 'hp',
            ma: 'HP',
            ten: tenHocPhi,
            dvt: 'tháng',
            sl: 1,
            gia: donGiaHocPhi
         },
         {
            id: 'tienan',
            ma: 'TA',
            ten: `TIỀN ĂN THÁNG ${thangMmYyyy}`,
            dvt: 'tháng',
            sl: 1,
            gia: donGiaTienAn
         }
      ];

      // Buyer profile (kèm CCCD & địa chỉ từ hồ sơ học sinh)
      const buyer = {
         ten: hv.tenhv || record.tenhv || 'Khách hàng',
         nguoiMua: hv.hotenba || hv.tenme || hv.tenhv || '',
         sdt: hv.sdtba || hv.sdtme || hv.sdt || record.sdt || '',
         diachi: hv.diachi || record.diachi || '',
         mst: '',
         email: '',
         mahv,
         cccd: hv.cccd || record.cccd || ''
      };

      setMatbaoModal({
         isOpen: true,
         data: {
            invoice: record,
            buyer,
            items,
            options: {
               mauSo: matbaoCfg.khmshDon || '1',
               kiHieu: matbaoCfg.khhDon || 'C26TAT',
               loaiHDon: Number(matbaoCfg.loaiHDon) === 1 ? 1 : 0,
               hinhThucTT: matbaoCfg.hinhThucTT || 'TM/CK',
               ghiChu: `Thu học phí ${record.thoiluong || ''}`.trim()
            }
         }
      });

      // Tự động tải template mẫu hóa đơn trong nền nếu chưa có
      if (matbaoTemplates.length === 0) {
         getMatBaoTemplates().then(list => {
            if (Array.isArray(list) && list.length > 0) {
               setMatbaoTemplates(list);
            }
         }).catch(() => { });
      }
   };

   const handleSaveMatbaoConfig = (e) => {
      e?.preventDefault();
      saveMatBaoConfig(matbaoConfigModal.data);
      setMatbaoConfigModal({ isOpen: false, data: matbaoConfigModal.data });
      alert('Đã lưu cấu hình Mắt Bão thành công!');
   };


   const handleOpenEditInvoice = (invoice) => {
      setEditInvoiceModal({
         isOpen: true,
         data: {
            ...invoice,
            hocphi: pCur(invoice.hocphi),
            giamhocphi: pCur(invoice.giamhocphi),
            trutienan: pCur(invoice.trutienan),
            tiennghiphep: pCur(invoice.tiennghiphep),
            trutiendangoai: pCur(invoice.trutiendangoai),
            tongcong: pCur(invoice.tongcong),
            dadong: pCur(invoice.dadong),
            conno: pCur(invoice.conno)
         },
         password: ''
      });
   };

   const handleSaveEditInvoice = (e) => {
      e.preventDefault();
      setDeletePassword('');
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận sửa phiếu thu HP',
         message: 'Mọi thay đổi về số tiền sẽ ảnh hưởng đến báo cáo tài chính và công nợ của học sinh. Bạn có chắc chắn muốn cập nhật không?',
         actionType: 'EDIT_HOADON'
      });
   };

   const handleOpenEditBill = (bill) => {
      const parsed = parseNoidung(bill.hanghoa);
      const items = parsed.rows.map(row => ({
         mahang: row[0] || '',
         tenhang: row[1] || '',
         dvt: row[2] || '',
         qty: parseInt(row[3], 10) || 0,
         giaban: pCur(row[4]),
         thanhtien: pCur(row[5])
      }));

      setEditBillModal({
         isOpen: true,
         data: {
            ...bill,
            items,
            tongcong: pCur(bill.tongcong),
            chietkhau: pCur(bill.chietkhau),
            loinhuan: pCur(bill.loinhuan),
            dadong: pCur(bill.dadong || bill.tongcong),
            conno: pCur(bill.conno || 0),
            hinhthuc: bill.hinhthuc || walletsConfig[0]?.name || 'Tiền mặt'
         },
         password: ''
      });
   };

   const handleSaveEditBill = (e) => {
      e.preventDefault();
      setDeletePassword('');
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận sửa bill',
         message: 'Mọi thay đổi về giá trị bill sẽ ảnh hưởng đến dòng tiền và báo cáo lợi nhuận. Bạn có chắc chắn muốn cập nhật không?',
         actionType: 'EDIT_BILL'
      });
   };

   const handleOpenEditPhieu = (phieu) => {
      setEditPhieuModal({
         isOpen: true,
         data: { ...phieu, chiphi: pCur(phieu.chiphi) },
         password: ''
      });
   };

   const handleSaveEditPhieu = (e) => {
      e.preventDefault();
      setDeletePassword('');
      setConfirmDialog({
         isOpen: true,
         title: `Xác nhận sửa phiếu ${editPhieuModal.data.loaiphieu === 'Thu' ? 'thu' : 'chi'}`,
         message: 'Việc sửa phiếu sẽ ảnh hưởng đến báo cáo tài chính. Bạn có chắc chắn muốn cập nhật không?',
         actionType: 'EDIT_PHIEU'
      });
   };

   const executeConfirmAction = async () => {
      setConfirmDialog(prev => ({ ...prev, isOpen: false }));

      if (confirmDialog.actionType === 'DELETE') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (deletePassword !== auth.user?.password) {
            alert('Mật khẩu không đúng, vui lòng thử lại!');
            return;
         }

         const { idField, idVal, table } = confirmDialog.payload;

         // NEW: Revert stock if deleting NhapKho or BillHangHoa
         if (table === 'tbl_nhapkho') {
            const { data: record } = await supabase.from('tbl_nhapkho').select('mahang, soluong').eq(idField, idVal).single();
            if (record) {
               const { data: product } = await supabase.from('tbl_hanghoa').select('soluong').eq('mahang', record.mahang).single();
               if (product) {
                  const newQty = (parseInt(product.soluong) || 0) - (parseInt(record.soluong) || 0);
                  await supabase.from('tbl_hanghoa').update({ soluong: newQty }).eq('mahang', record.mahang);
               }
            }
         } else if (table === 'tbl_billhanghoa') {
            const { data: record } = await supabase.from('tbl_billhanghoa').select('hanghoa').eq(idField, idVal).single();
            if (record && record.hanghoa) {
               const parsed = parseNoidung(record.hanghoa);
               // headers: [mahang, tenhang, dvt, sl, dg, tt]
               for (const row of parsed.rows) {
                  const ma = row[0];
                  const sl = parseInt(row[3]) || 0;
                  if (ma && sl > 0) {
                     const { data: product } = await supabase.from('tbl_hanghoa').select('soluong').eq('mahang', ma).single();
                     if (product) {
                        const newQty = (parseInt(product.soluong) || 0) + sl;
                        await supabase.from('tbl_hanghoa').update({ soluong: newQty }).eq('mahang', ma);
                     }
                  }
               }
            }
         }

         const { error } = await supabase.from(table).update({ daxoa: 'Đã xóa' }).eq(idField, idVal);
         if (error) alert('Lỗi khi xoá: ' + error.message);
         else {
            const detailDesc = `[XÓA] Bảng: ${table} | Mã: ${idVal}`;
            insertLog(detailDesc);
            fetchData();
            fetchBalances();
            // Refresh products if needed
            if (table === 'tbl_nhapkho' || table === 'tbl_billhanghoa') {
               const { data: hhs } = await supabase.from('tbl_hanghoa').select('*');
               setProductList((hhs || []).filter(h => h.daxoa !== 'Đã Xóa'));
            }
         }
      } else if (confirmDialog.actionType === 'EDIT_BILL') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (deletePassword !== auth.user?.password) {
            alert('Mật khẩu không đúng, vui lòng thử lại!');
            return;
         }

         const { mabill, items, chietkhau, loinhuan, hinhthuc, tongcong, dadong, conno, noidung } = editBillModal.data;

         let csvStr = "Mã Hàng,Tên Hàng,Đơn Vị Tính,Số Lượng,Đơn Giá,Thành Tiền\n";
         csvStr += items.map(c => {
            const mahang = `"${(c.mahang || '').replace(/"/g, '""')}"`;
            const tenhang = `"${(c.tenhang || '').replace(/"/g, '""')}"`;
            const dvt = `"${(c.dvt || '').replace(/"/g, '""')}"`;
            const sl = c.qty;
            const dg = `"${fCur(c.giaban)}"`;
            const tt = `"${fCur(c.giaban * c.qty)}"`;
            return `${mahang},${tenhang},${dvt},${sl},${dg},${tt}`;
         }).join('\n');

         const { error } = await supabase.from('tbl_billhanghoa').update({
            tongcong: tongcong.toString(),
            chietkhau: chietkhau.toString(),
            loinhuan: loinhuan.toString(),
            dadong: dadong.toString(),
            conno: conno.toString(),
            noidung: noidung || '',
            hinhthuc,
            hanghoa: csvStr,
            dasua: true
         }).eq('mabill', mabill);

         if (error) {
            alert('Lỗi cập nhật bill hàng: ' + error.message);
         } else {
            const detailDesc = `[SỬA BILL] Mã: ${mabill} | Tổng: ${fCur(tongcong)} | Học sinh: ${hvMap[editBillModal.data.mahv]?.tenhv || 'Khách vãng lai'}`;
            insertLog(detailDesc);
            alert('Cập nhật bill hàng thành công!');
            setEditBillModal({ isOpen: false, data: null, password: '' });
            setDeletePassword('');
            fetchData();
            fetchBalances();
         }
      } else if (confirmDialog.actionType === 'CONFIRM_CANDOI') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (deletePassword !== auth.user?.password) {
            alert('Mật khẩu của bạn không đúng, vui lòng thử lại!');
            return;
         }
         const currentUser = auth.user?.username || auth.user?.tennv || 'Tài khoản ẩn';
         const manv = auth.user?.manv || '';
         const localNow = createLocalDateTime();

         // 1. Insert into tbl_candoidongtien
         const { error: err1 } = await supabase.from('tbl_candoidongtien').insert([{
            noidung: canDoiData.noidung,
            manv: manv,
            created_at: localNow,
            vi1: { dauky: initialBalances.vi1, truoc: currentBalances.vi1, sau: getCanDoiAmount('vi1') },
            vi2: { dauky: initialBalances.vi2, truoc: currentBalances.vi2, sau: getCanDoiAmount('vi2') },
            vi3: { dauky: initialBalances.vi3, truoc: currentBalances.vi3, sau: getCanDoiAmount('vi3') },
            vi4: { dauky: initialBalances.vi4, truoc: currentBalances.vi4, sau: getCanDoiAmount('vi4') }
         }]);

         if (err1) {
            alert('Lỗi khi lưu thông tin cân đối: ' + err1.message);
            return;
         }

         // 2. Create a new opening-balance milestone after each balance action
         const res2 = await supabase.from('tbl_tiendauky').insert([{
            ngaylap: localNow,
            vi1: getCanDoiAmount('vi1').toString(),
            vi2: getCanDoiAmount('vi2').toString(),
            vi3: getCanDoiAmount('vi3').toString(),
            vi4: getCanDoiAmount('vi4').toString(),
            nguoilap: currentUser
         }]);

         if (res2.error) {
            alert('Lỗi khi cập nhật tiền đầu kỳ: ' + res2.error.message);
         } else {
            const detailDesc = `[CÂN ĐỐI QUỸ] Nội dung: ${canDoiData.noidung}`;
            insertLog(detailDesc);
            setCanDoiModal(false);
            fetchBalances();
            fetchData();
            alert('Cân đối dòng tiền thành công!');
         }
      } else if (confirmDialog.actionType === 'EDIT_HOADON') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (deletePassword !== auth.user?.password) {
            alert('Mật khẩu không đúng, vui lòng thử lại!');
            return;
         }

         const r = editInvoiceModal.data;
         const { error } = await supabase.from('tbl_hd')
            .update({
               ngaylap: r.ngaylap,
               thoiluong: r.thoiluong,
               sobuoihoc: r.sobuoihoc,
               ngaybatdau: r.ngaybatdau,
               ngayketthuc: r.ngayketthuc,
               hocphi: r.hocphi.toString(),
               giamhocphi: r.giamhocphi.toString(),
               trutienan: r.trutienan ? r.trutienan.toString() : '0',
               tiennghiphep: r.tiennghiphep ? r.tiennghiphep.toString() : '0',
               trutiendangoai: r.trutiendangoai ? r.trutiendangoai.toString() : '0',
               phuthu: r.phuthu ? (typeof r.phuthu === 'string' ? r.phuthu : JSON.stringify(r.phuthu)) : null,
               tienan: r.tienan ? (typeof r.tienan === 'string' ? r.tienan : JSON.stringify(r.tienan)) : null,
               tongcong: r.tongcong.toString(),
               dadong: r.dadong.toString(),
               conno: r.conno.toString(),
               hinhthuc: r.hinhthuc,
               ghichu: r.ghichu,
               dasua: true
            })
            .eq('mahd', r.mahd);

         if (error) {
            alert("Lỗi khi cập nhật hóa đơn: " + error.message);
         } else {
            const detailDesc = `[SỬA PHIẾU THU HP] Mã: ${r.mahd} | Tổng: ${fCur(r.tongcong)} | Học sinh: ${hvMap[r.mahv]?.tenhv || '_'}`;
            insertLog(detailDesc);
            setEditInvoiceModal({ isOpen: false, data: null, password: '' });
            setDeletePassword('');
            fetchData();
            fetchBalances();
            alert("Cập nhật hóa đơn thành công!");
         }
      } else if (confirmDialog.actionType === 'EDIT_PHIEU') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (deletePassword !== auth.user?.password) {
            alert('Mật khẩu không đúng, vui lòng thử lại!');
            return;
         }

         const r = editPhieuModal.data;
         const { error } = await supabase.from('tbl_phieuchi')
            .update({
               ngaylap: r.ngaylap,
               hangmucchi: r.hangmucchi,
               mota: r.mota,
               chiphi: r.chiphi.toString(),
               manv: r.manv,
               hinhthuc: r.hinhthuc,
               dasua: true
            })
            .eq('maphieuchi', r.maphieuchi);

         if (error) {
            alert("Lỗi khi cập nhật phiếu: " + error.message);
         } else {
            const detailDesc = `[SỬA PHIẾU ${r.loaiphieu === 'Thu' ? 'THU' : 'CHI'}] Mã: ${r.maphieuchi} | Tổng: ${fCur(r.chiphi)}`;
            insertLog(detailDesc);
            setEditPhieuModal({ isOpen: false, data: null, password: '' });
            setDeletePassword('');
            fetchData();
            fetchBalances();
            alert(`Cập nhật phiếu ${r.loaiphieu === 'Thu' ? 'thu' : 'chi'} thành công!`);
         }
      }
   };




   useEffect(() => {
      const handleAfterPrint = () => {
         setPrintReceipt(null);
         setPrintLuong(null);
         setPrintHoaDon(null);
         setPrintBill(null);
      };
      window.addEventListener('afterprint', handleAfterPrint);
      return () => window.removeEventListener('afterprint', handleAfterPrint);
   }, []);

   // Relational mappings
   const [hvMap, setHvMap] = useState({});
   const [nvMap, setNvMap] = useState({});
   const [nvStkMap, setNvStkMap] = useState({});
   const [hhMap, setHhMap] = useState({});

   useEffect(() => {
      const fetchDicts = async () => {
         const [{ data: hvs }, { data: lops }] = await Promise.all([
            supabase.from('tbl_hv').select('mahv, tenhv, sdtba, sdtme, cccd, diachi, hotenba, tenme, malop'),
            supabase.from('tbl_lop').select('malop, tenlop')
         ]);
         const lopM = {};
         (lops || []).forEach(l => {
            if (l.malop) lopM[l.malop] = l.tenlop || l.malop;
         });
         const resolveTenLop = (malopVal) => {
            if (!malopVal) return '';
            if (lopM[malopVal]) return lopM[malopVal];
            if (String(malopVal).includes(',')) {
               return String(malopVal).split(',').map(m => lopM[m.trim()] || m.trim()).filter(Boolean).join(', ');
            }
            return malopVal;
         };
         const hVM = {};
         (hvs || []).forEach(h => {
            hVM[h.mahv] = {
               tenhv: h.tenhv,
               sdt: h.sdtba || h.sdtme || '',
               cccd: h.cccd || '',
               diachi: h.diachi || '',
               hotenba: h.hotenba || '',
               tenme: h.tenme || '',
               malop: h.malop || '',
               tenlop: resolveTenLop(h.malop)
            };
         });
         setHvMap(hVM);

         const { data: nvs } = await supabase.from('tbl_nv').select('manv, tennv, stk');
         const nVM = {}; const nStkM = {};
         (nvs || []).forEach(n => {
            nVM[n.manv] = n.tennv;
            nStkM[n.manv] = n.stk || '';
         });
         setNvMap(nVM);
         setNvStkMap(nStkM);

         const { data: hhs } = await supabase.from('tbl_hanghoa').select('*');
         const hhM = {}; (hhs || []).forEach(h => hhM[h.mahang] = h.tenhang); setHhMap(hhM);
         setProductList((hhs || []).filter(h => h.daxoa !== 'Đã Xóa'));
      };
      fetchDicts();
      fetchBalances();
   }, [fetchBalances]);



   const handleSaveBalances = async (e) => {
      e.preventDefault();
      const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
      const currentUser = auth.user?.username || auth.user?.tennv || 'Tài khoản ẩn';
      const localNow = createLocalDateTime();
      await supabase.from('tbl_tiendauky').insert([{
         ngaylap: localNow,
         vi1: balanceData.vi1 ? balanceData.vi1.toString() : '0',
         vi2: balanceData.vi2 ? balanceData.vi2.toString() : '0',
         vi3: balanceData.vi3 ? balanceData.vi3.toString() : '0',
         vi4: balanceData.vi4 ? balanceData.vi4.toString() : '0',
         nguoilap: currentUser
      }]);
      setBalanceModal(false);
      fetchBalances();
   };

   const handleOpenHistory = async () => {
      setLoading(true);
      const { data, error } = await supabase.from('tbl_candoidongtien').select('*').order('id', { ascending: false });
      if (error) {
         alert('Lỗi khi tải lịch sử: ' + error.message);
      } else {
         setHistoryData(data || []);
         setIsHistoryModalOpen(true);
      }
      setLoading(false);
   };

   const handleOpenCanDoi = () => {
      setCanDoiData({
         vi1: currentBalances.vi1.toString(),
         vi2: currentBalances.vi2.toString(),
         vi3: currentBalances.vi3.toString(),
         vi4: currentBalances.vi4.toString(),
         noidung: 'Cân đối dòng tiền định kỳ'
      });
      setCanDoiModal(true);
   };

   const handleSaveCanDoi = (e) => {
      e.preventDefault();
      setDeletePassword('');
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận cân đối dòng tiền',
         message: 'Hành động này sẽ cập nhật số thực tế hiện có trong các ví và tạo mốc đầu kỳ mới. Bạn có chắc chắn không?',
         actionType: 'CONFIRM_CANDOI',
         payload: null
      });
   };
   const getCanDoiAmount = (walletId) => pCur(canDoiData[walletId]);

   const getDateRange = useCallback(() => {
      const today = new Date();
      let startObj, endObj;

      switch (dateFilter) {
         case 'today':
            startObj = new Date(today); endObj = new Date(today); break;
         case 'yesterday':
            startObj = new Date(today); startObj.setDate(startObj.getDate() - 1);
            endObj = new Date(today); endObj.setDate(endObj.getDate() - 1); break;
         case '7days':
            startObj = new Date(today); startObj.setDate(startObj.getDate() - 7);
            endObj = new Date(today); break;
         case 'this_month':
            startObj = new Date(today.getFullYear(), today.getMonth(), 1);
            endObj = new Date(today); break;
         case 'last_month':
            startObj = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            endObj = new Date(today.getFullYear(), today.getMonth(), 0); break;
         case 'custom':
            startObj = customDateRange.start ? new Date(customDateRange.start) : new Date(today);
            endObj = customDateRange.end ? new Date(customDateRange.end) : new Date(today);
            break;
         default:
            startObj = null; endObj = null;
      }

      const formatLocalTimestamp = (date, isEnd) => {
         if (!date) return null;
         const y = date.getFullYear();
         const m = String(date.getMonth() + 1).padStart(2, '0');
         const d = String(date.getDate()).padStart(2, '0');

         const now = new Date();
         const isToday = y === now.getFullYear() &&
            date.getMonth() === now.getMonth() &&
            date.getDate() === now.getDate();

         if (isEnd && isToday) {
            const hh = String(now.getHours()).padStart(2, '0');
            const mm = String(now.getMinutes()).padStart(2, '0');
            const ss = String(now.getSeconds()).padStart(2, '0');
            return `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
         }

         return `${y}-${m}-${d}T${isEnd ? '23:59:59' : '00:00:00'}+07:00`;
      };

      return {
         start: formatLocalTimestamp(startObj, false),
         end: formatLocalTimestamp(endObj, true),
         startObj,
         endObj
      };
   }, [dateFilter, customDateRange]);

   const fetchData = useCallback(async () => {
      setLoading(true);
      const { start, end, startObj, endObj } = getDateRange();

      const formatDisplayDate = (d) => {
         if (!d) return '';
         return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
      };

      if (startObj && endObj) {
         setActiveDateRangeStr(`(Từ ${formatDisplayDate(startObj)} đến ${formatDisplayDate(endObj)})`);
      } else {
         setActiveDateRangeStr('');
      }

      const sumBy = (arr, field) => safeParse(arr).reduce((sum, item) => sum + pCur(item[field]), 0);

      const buildQuery = async (table, dateField) => {
         let q = supabase.from(table).select('*');
         if (start) q = q.gte(dateField, start);
         if (end) q = q.lte(dateField, end);
         let res = await q;
         if (res.error && (res.error.message || '').toLowerCase().includes('schema cache')) {
            let qBase = baseSupabase.from(table).select('*');
            if (start) qBase = qBase.gte(dateField, start);
            if (end) qBase = qBase.lte(dateField, end);
            res = await qBase;
         }
         return res;
      };

      const buildAllQuery = async (table) => {
         let q = supabase.from(table).select('*');
         let res = await q;
         if (res.error && (res.error.message || '').toLowerCase().includes('schema cache')) {
            let qBase = baseSupabase.from(table).select('*');
            res = await qBase;
         }
         return res;
      };

      const [resChi, resKho, resHd, resBill, resThongBao, resLuong, resAllHd] = await Promise.all([
         buildQuery('tbl_phieuchi', 'ngaylap'),
         buildQuery('tbl_nhapkho', 'ngaynhap'),
         buildQuery('tbl_hd', 'ngaylap'),
         buildQuery('tbl_billhanghoa', 'ngaylap'),
         buildAllQuery('tbl_thongbao'), // Doanh thu dự kiến là dòng tiền tương lai - không lọc theo thời gian
         buildQuery('tbl_luong', 'ngaylap'),
         buildAllQuery('tbl_hd') // Kiểm tra toàn bộ biên lai học phí đã đóng để gạch nợ chính xác
      ]);

      const chiList = resChi.data || [];
      const khoList = resKho.data || [];
      const hdList = resHd.data || [];
      const billList = resBill.data || [];
      const thongBaoList = resThongBao.data || [];
      const luongList = resLuong.data || [];

      const filterByWallet = (list) => {
         if (!hinhThucFilter) return list;
         return list.filter(item => {
            const val = item.hinhthuc || item.Hinhthuc;
            return val && val.toLowerCase() === hinhThucFilter.toLowerCase();
         });
      };

      const finalChi = filterByWallet(chiList);
      const finalKho = filterByWallet(khoList);
      const finalHd = filterByWallet(hdList);
      const finalBill = filterByWallet(billList);
      const finalThongBao = filterByWallet(thongBaoList);
      const finalLuong = filterByWallet(luongList);

      const allActiveHDs = (resAllHd.data || resHd.data || []).filter(h => !isDeleted(h));
      const paidInvoiceKeys = new Set(
         allActiveHDs
            .map(buildTuitionMatchKey)
            .filter(Boolean)
      );

      const isNoticePaid = (tb) => {
         if (!tb) return false;
         if (String(tb.daxoa || '').toLowerCase() === 'đã xác nhận') return true;
         const noticeKey = buildTuitionMatchKey(tb);
         if (noticeKey && paidInvoiceKeys.has(noticeKey)) return true;

         const tbMahv = String(tb.mahv || '').trim().toLowerCase();
         if (!tbMahv) return false;

         const tbPeriod = normalizeTuitionPeriod(tb.thoiluong);
         return allActiveHDs.some(h => {
            const hMahv = String(h.mahv || '').trim().toLowerCase();
            if (hMahv !== tbMahv) return false;
            if (tbPeriod && normalizeTuitionPeriod(h.thoiluong) === tbPeriod) return true;
            if (tb.ngaybatdau && tb.ngayketthuc && h.ngaybatdau && h.ngayketthuc) {
               if (String(h.ngaybatdau).slice(0, 10) === String(tb.ngaybatdau).slice(0, 10) &&
                  String(h.ngayketthuc).slice(0, 10) === String(tb.ngayketthuc).slice(0, 10)) {
                  return true;
               }
            }
            return false;
         });
      };

      // Chỉ lấy thông báo mới nhất cho mỗi học sinh (xuất thông báo mới sẽ đè lên thông báo cũ)
      const latestNoticeByStudent = [];
      const seenStudents = new Set();
      [...finalThongBao]
         .filter(tb => !isDeleted(tb) && String(tb.daxoa || '').toLowerCase() !== 'đã xác nhận')
         .sort((a, b) => new Date(b.ngaylap || 0) - new Date(a.ngaylap || 0))
         .forEach(tb => {
            const studentKey = String(tb.mahv || '').trim().toLowerCase();
            if (!studentKey || seenStudents.has(studentKey)) return;
            seenStudents.add(studentKey);
            latestNoticeByStudent.push(tb);
         });

      // Chỉ giữ các thông báo chưa đóng biên lai thu học phí
      const pendingNotices = latestNoticeByStudent.filter(tb => !isNoticePaid(tb));

      setStats({
         phieuChi: finalChi.filter(c => !isDeleted(c) && (!c.loaiphieu || c.loaiphieu === 'Chi')).reduce((s, c) => s + pCur(c.chiphi), 0),
         chiLuong: finalLuong.filter(l => !isDeleted(l) && (l.trangthai === 'Đã chi' || l.trangthai === 'Đã duyệt')).reduce((s, l) => s + pCur(l.thucnhan), 0),
         thuKhac: finalChi.filter(c => !isDeleted(c) && c.loaiphieu === 'Thu').reduce((s, c) => s + pCur(c.chiphi), 0),
         nhapKho: finalKho.filter(k => !isDeleted(k)).reduce((s, k) => s + pCur(k.thanhtien), 0),
         thuHocPhi: finalHd.filter(h => !isDeleted(h)).reduce((s, h) => s + pCur(h.dadong), 0),
         thuBanHang: finalBill.filter(b => !isDeleted(b)).reduce((s, b) => s + pCur(b.tongcong), 0),
         doanhThuDuKien: pendingNotices.reduce((s, tb) => s + pCur(tb.conno || tb.tongcong), 0)
      });

      let activeDataRaw = [];
      if (activeSubTab === 'phieuchi') activeDataRaw = chiList;
      else if (activeSubTab === 'hoadon') activeDataRaw = hdList;
      else if (activeSubTab === 'nhapkho') activeDataRaw = khoList;
      else if (activeSubTab === 'billhang' || activeSubTab === 'billhanghoa') activeDataRaw = billList;
      else if (activeSubTab === 'doanhthudukien') activeDataRaw = pendingNotices;
      else if (activeSubTab === 'phieuluong') activeDataRaw = luongList;

      let orderBy = activeSubTab === 'nhapkho' ? 'ngaynhap' : 'ngaylap';
      const sorted = [...activeDataRaw].sort((a, b) => {
         const aDel = isDeleted(a);
         const bDel = isDeleted(b);
         if (aDel !== bDel) return aDel ? 1 : -1;
         return new Date(b[orderBy]) - new Date(a[orderBy]);
      });
      setData(sorted);

      setLoading(false);
   }, [activeSubTab, getDateRange, hinhThucFilter]);

   useEffect(() => {
      setSearchTerm('');
      fetchData();
   }, [fetchData]);

   const fCur = (val) => {
      if (val === undefined || val === null || val === '') return '0';
      const sVal = String(val).replace(/,/g, '');
      if (sVal === '-') return '-';
      const parsed = parseInt(sVal, 10);
      return isNaN(parsed) ? '0' : parsed.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
   };

   const formatDate = (isoStr) => {
      if (!isoStr) return '';
      const d = new Date(isoStr);
      return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
   };

   const formatDateRaw = (isoStr) => {
      if (!isoStr) return '';
      const d = new Date(isoStr);
      return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
   };

   const handleExportExcel = () => {
      let headers = [];
      let mappedData = [];
      if (activeSubTab === 'phieuchi') {
         headers = ['Mã phiếu', 'Ngày lập', 'Loại', 'Hạng mục', 'Mô tả', 'Số tiền', 'Hình thức', 'Nhân viên'];
         mappedData = data.map(i => [i.maphieuchi, formatDate(i.ngaylap), i.loaiphieu || 'Chi', i.hangmucchi, i.mota, fCur(i.chiphi), i.hinhthuc, nvMap[i.manv] || i.manv || i.nhanvien]);
      } else if (activeSubTab === 'hoadon') {
         headers = ['Số phiếu', 'Ngày lập', 'Tên học sinh', 'Lớp', 'Người lập', 'Thời lượng', 'Hình thức', 'Tổng cộng', 'Giảm học phí', 'Trừ tiền ăn', 'Trừ HP nghỉ', 'Trừ tiền dã ngoại', 'Đã đóng', 'Phụ thu', 'Đã thu', 'Còn nợ'];
         mappedData = data.map(i => [i.mahd, formatDate(i.ngaylap), hvMap[i.mahv]?.tenhv || i.tenhv || i.mahv, i.tenlop, nvMap[i.manv] || i.nhanvien, i.thoiluong, i.hinhthuc, fCur(i.tongcong), fCur(i.giamhocphi), fCur(i.trutienan), fCur(i.tiennghiphep), fCur(i.trutiendangoai), fCur(i.dadong), fCur(i.thukhac), fCur(i.dadong), fCur(i.conno)]);
      } else if (activeSubTab === 'nhapkho') {
         headers = ['Mã nhập', 'Ngày nhập', 'Sản phẩm', 'Nhà cung cấp', 'Nhân viên', 'Hình thức', 'Số lượng', 'Giá nhập', 'Thành tiền'];
         mappedData = data.map(i => [i.manhapkho, formatDate(i.ngaynhap), hhMap[i.mahang] || i.mahang, i.nhacungcap, nvMap[i.manv] || i.manv, i.hinhthuc, i.soluong, fCur(i.gianhap), fCur(i.thanhtien)]);
      } else if (activeSubTab === 'billhang' || activeSubTab === 'billhanghoa') {
         headers = ['Mã Bill', 'Ngày bán', 'Khách hàng', 'Tên lớp', 'Sản phẩm', 'Chiết khấu', 'Tổng thu', 'Đã đóng', 'Còn nợ', 'Lợi nhuận', 'Hình thức', 'Người bán'];
         mappedData = data.map(i => {
            let spSummary = i.hanghoa || '';
            if (spSummary.includes('Tên Hàng')) {
               const parsed = parseNoidung(spSummary);
               spSummary = parsed.rows.map(r => `${r[1]} (x${r[3]})`).join('; ');
            }
            return [i.mabill, formatDate(i.ngaylap), hvMap[i.mahv]?.tenhv || i.tenhv || 'Khách vãng lai', hvMap[i.mahv]?.tenlop || i.tenlop || '', spSummary, fCur(i.chietkhau), fCur(i.tongcong), fCur(i.dadong || i.tongcong), fCur(i.conno || 0), fCur(i.loinhuan), i.hinhthuc, nvMap[i.manv] || i.nhanvien];
         });
      } else if (activeSubTab !== 'doanhthudukien') {
         alert('Chưa hỗ trợ xuất cho tab này'); return;
      }

      if (activeSubTab === 'doanhthudukien') {
         headers = ['S\u1ed1 th\u00f4ng b\u00e1o', 'Ng\u00e0y l\u1eadp', 'T\u00ean h\u1ecdc sinh', 'L\u1edbp', 'Ng\u01b0\u1eddi l\u1eadp', 'Th\u1eddi l\u01b0\u1ee3ng', 'H\u00ecnh th\u1ee9c', 'T\u1ed5ng c\u1ed9ng', 'Gi\u1ea3m h\u1ecdc ph\u00ed', 'C\u00f2n d\u1ef1 ki\u1ebfn'];
         mappedData = data.map(i => [i.mahd, formatDate(i.ngaylap), hvMap[i.mahv]?.tenhv || i.tenhv || i.mahv, i.tenlop, nvMap[i.manv] || i.nhanvien || i.manv, i.thoiluong, i.hinhthuc, fCur(i.tongcong), fCur(i.giamhocphi), fCur(i.conno || i.tongcong)]);
      } else if (!headers.length) {
         alert('Ch\u01b0a h\u1ed7 tr\u1ee3 xu\u1ea5t cho tab n\u00e0y'); return;
      }

      const csvContent = '\uFEFF' + [headers.join(',')].concat(mappedData.map(row => row.map(v => `"${(v || '').toString().replace(/"/g, '""')}"`).join(','))).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `DanhSach_${activeSubTab}_${new Date().getTime()}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
   };

   // Xuất Excel hóa đơn đỏ (lấy trực tiếp từ API Mắt Bão theo filter hiện tại của tab)
   const handleExportMatBaoInvoices = async () => {
      if (exportingMatBaoExcel) return;

      const toIsoDate = (d) => d
         ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
         : '';
      const { startObj, endObj } = getDateRange();
      const receiptDateTimes = (data || [])
         .map(item => new Date(item.ngaylap).getTime())
         .filter(time => Number.isFinite(time));
      const earliestReceipt = receiptDateTimes.length
         ? new Date(receiptDateTimes.reduce((min, time) => (time < min ? time : min), receiptDateTimes[0]))
         : null;
      const fromObj = startObj || earliestReceipt || new Date(new Date().getFullYear(), 0, 1);
      const toObj = endObj || new Date();
      const fromDate = toIsoDate(fromObj);
      // Hóa đơn có thể được phát hành sau ngày lập phiếu thu nên luôn tra tới hôm nay
      const toDate = toObj > new Date() ? toIsoDate(toObj) : toIsoDate(new Date());

      setExportingMatBaoExcel(true);
      try {
         const matbaoCfg = getMatBaoConfig(config);
         let invoices = await getMatBaoInvoices({
            fromDate,
            toDate,
            khmshDon: matbaoCfg.khmshDon || '',
            khhDon: matbaoCfg.khhDon || ''
         });
         if (!invoices.length) {
            alert(`Không tìm thấy hóa đơn đỏ nào trên Mắt Bão trong khoảng ${formatDateRaw(fromDate)} - ${formatDateRaw(toDate)} (mẫu số ${matbaoCfg.khmshDon}, ký hiệu ${matbaoCfg.khhDon}).`);
            return;
         }

         // Áp filter hiện tại (tìm kiếm / hình thức): hóa đơn gắn được phiếu thu thì lọc theo phiếu thu,
         // hóa đơn không gắn được phiếu thu thì lọc trực tiếp trên dữ liệu hóa đơn.
         const lowerQ = String(searchTerm || '').trim().toLowerCase();
         const receiptsByMahd = new Map();
         (data || []).forEach(item => {
            const key = String(item.mahd || '').trim();
            if (key) receiptsByMahd.set(key, item);
         });
         const passesReceiptFilters = (item) => {
            if (hinhThucFilter) {
               const val = item.hinhthuc || item.Hinhthuc;
               if (!val || val.toLowerCase() !== hinhThucFilter.toLowerCase()) return false;
            }
            if (!lowerQ) return true;
            if (JSON.stringify(item).toLowerCase().includes(lowerQ)) return true;
            const studentName = String(hvMap[item.mahv]?.tenhv || item.tenhv || '').toLowerCase();
            return studentName.includes(lowerQ);
         };
         const getLinkedReceipt = (inv) => {
            const direct = String(inv.mtChieu || '').trim();
            if (direct && receiptsByMahd.has(direct)) return receiptsByMahd.get(direct);
            const matched = String(inv.maTraCuu || '').match(/^HD_(.+)_\d+$/);
            const fromMaTraCuu = matched ? matched[1].trim() : '';
            if (fromMaTraCuu && receiptsByMahd.has(fromMaTraCuu)) return receiptsByMahd.get(fromMaTraCuu);
            return null;
         };
         const invoiceMatchesFilters = (inv) => {
            if (hinhThucFilter) {
               const htt = String(inv.httToan || '').toLowerCase();
               if (!htt.includes(hinhThucFilter.toLowerCase())) return false;
            }
            if (lowerQ) {
               const hayStack = [JSON.stringify(inv), inv.mtChieu, inv.maTraCuu].join(' ').toLowerCase();
               if (!hayStack.includes(lowerQ)) return false;
            }
            return true;
         };
         if (lowerQ || hinhThucFilter) {
            invoices = invoices.filter(inv => {
               const receipt = getLinkedReceipt(inv);
               if (receipt) return passesReceiptFilters(receipt);
               return invoiceMatchesFilters(inv);
            });
         }
         if (!invoices.length) {
            alert('Không tìm thấy hóa đơn đỏ nào trên Mắt Bão khớp với bộ lọc hiện tại.');
            return;
         }

         // Sắp xếp theo mã phiếu (mahd, vd. HD00012) giảm dần
         const getReceiptCode = (inv) => {
            const direct = String(inv.mtChieu || '').trim();
            if (direct) return direct;
            const matched = String(inv.maTraCuu || '').match(/^HD_(.+)_\d+$/);
            return matched ? matched[1].trim() : '';
         };
         const getReceiptCodeNumber = (code) => {
            const digits = String(code || '').replace(/\D/g, '');
            return digits ? parseInt(digits, 10) : -1;
         };
         invoices = [...invoices].sort((a, b) => {
            const aCode = getReceiptCode(a);
            const bCode = getReceiptCode(b);
            const aNum = getReceiptCodeNumber(aCode);
            const bNum = getReceiptCodeNumber(bCode);
            if (aNum !== bNum) return bNum - aNum;
            return bCode.localeCompare(aCode, 'vi');
         });

         const toMoney = (val) => {
            const num = Number(val);
            return Number.isFinite(num) ? num : 0;
         };
         const formatInvoiceDate = (val) => {
            if (!val) return '';
            const d = new Date(val);
            if (Number.isNaN(d.getTime())) return String(val);
            return d.toLocaleString('vi-VN', {
               hour: '2-digit', minute: '2-digit', second: '2-digit',
               day: '2-digit', month: '2-digit', year: 'numeric'
            });
         };
         const buyerName = (inv) => inv.nMua_Ten || inv.nMua_HVTNMHang || '';
         const invoiceItems = (inv) => (Array.isArray(inv.dshhdVu) ? inv.dshhdVu : []);
         const isHocPhiItem = (item) => {
            const code = String(item.mhhdVu || '').trim().toUpperCase();
            const name = String(item.thhdVu || '').toUpperCase();
            return code === 'HP' || name.includes('HỌC PHÍ');
         };
         const isTienAnItem = (item) => {
            const code = String(item.mhhdVu || '').trim().toUpperCase();
            const name = String(item.thhdVu || '').toUpperCase();
            return code === 'TA' || name.includes('TIỀN ĂN');
         };
         const sumItemAmount = (inv, matcher) => invoiceItems(inv)
            .filter(matcher)
            .reduce((sum, item) => sum + toMoney(item.thTien ?? item.tgTien), 0);

         const summaryHeaders = [
            'STT', 'Mẫu số', 'Ký hiệu', 'Số hóa đơn', 'Ngày lập', 'Loại hóa đơn', 'Tình trạng',
            'Hình thức thanh toán', 'Mã tra cứu', 'Mã phiếu thu', 'Mã số hóa đơn', 'Mã thông điệp', 'Mã CQT',
            'Tên người mua', 'Họ tên người mua hàng', 'MST', 'CCCD', 'Địa chỉ', 'Mã khách hàng',
            'Điện thoại', 'Email', 'Số tài khoản', 'Tên ngân hàng', 'Ghi chú',
            'Tiền học phí', 'Tiền ăn',
            'Tổng tiền chưa thuế', 'Tổng thuế', 'Tổng thanh toán', 'Số tiền bằng chữ', 'Số dòng hàng hóa'
         ];
         const summaryRows = invoices.map((inv, idx) => [
            idx + 1,
            inv.khmshDon || '',
            inv.khhDon || '',
            inv.shDon ?? '',
            formatInvoiceDate(inv.nLap),
            inv.tenLoaiHDon || '',
            inv.tenTThaiHDon || '',
            inv.httToan || '',
            inv.maTraCuu || '',
            inv.mtChieu || '',
            inv.maSoHDon || '',
            inv.maThongDiep || '',
            inv.mccqt || '',
            buyerName(inv),
            inv.nMua_HVTNMHang || '',
            inv.nMua_MST || '',
            inv.nMua_CCCDan || inv.nMua_NgCCCDan || '',
            inv.nMua_DChi || '',
            inv.nMua_MKHang || '',
            inv.nMua_SDThoai || '',
            inv.nMua_DCTDTu || '',
            inv.nMua_STKNHang || '',
            inv.nMua_TNHang || '',
            inv.gChu || '',
            sumItemAmount(inv, isHocPhiItem),
            sumItemAmount(inv, isTienAnItem),
            toMoney(inv.tgThTien),
            toMoney(inv.tgTThue),
            toMoney(inv.tgTTTBSo),
            inv.tgTTTBChu || '',
            Array.isArray(inv.dshhdVu) ? inv.dshhdVu.length : 0
         ]);

         const detailHeaders = [
            'Mẫu số', 'Ký hiệu', 'Số hóa đơn', 'Ngày lập', 'Mã tra cứu', 'Mã phiếu thu', 'Tên người mua',
            'STT', 'Mã hàng', 'Tên hàng hóa/dịch vụ', 'Đơn vị tính', 'Số lượng', 'Đơn giá',
            'Thành tiền chưa chiết khấu', 'Tỷ lệ chiết khấu (%)', 'Số tiền chiết khấu',
            'Thành tiền', 'Thuế suất (%)', 'Tiền thuế', 'Tổng tiền'
         ];
         const detailRows = [];
         invoices.forEach(inv => {
            (Array.isArray(inv.dshhdVu) ? inv.dshhdVu : []).forEach(item => {
               detailRows.push([
                  inv.khmshDon || '',
                  inv.khhDon || '',
                  inv.shDon ?? '',
                  formatInvoiceDate(inv.nLap),
                  inv.maTraCuu || '',
                  inv.mtChieu || '',
                  buyerName(inv),
                  item.stt ?? '',
                  item.mhhdVu || '',
                  item.thhdVu || '',
                  item.dvTinh || '',
                  toMoney(item.sLuong),
                  toMoney(item.dGia),
                  toMoney(item.thTienChuaCK),
                  toMoney(item.tlcKhau),
                  toMoney(item.stcKhau),
                  toMoney(item.thTien),
                  toMoney(item.tSuat),
                  toMoney(item.tThue),
                  toMoney(item.tgTien)
               ]);
            });
         });

         // Sheet dữ liệu gốc: giữ lại toàn bộ trường API Mắt Bão trả về
         const rawKeys = Array.from(new Set(invoices.flatMap(inv => Object.keys(inv))))
            .filter(key => key !== 'dshhdVu');
         const rawHeaders = [...rawKeys, 'dshhdVu'];
         const rawRows = invoices.map(inv => [
            ...rawKeys.map(key => {
               const val = inv[key];
               if (val === undefined || val === null) return '';
               return typeof val === 'object' ? JSON.stringify(val) : val;
            }),
            JSON.stringify(inv.dshhdVu || [])
         ]);

         const wb = XLSX.utils.book_new();
         const autoCols = (headers) => headers.map(h => ({ wch: Math.min(45, Math.max(14, String(h).length + 4)) }));

         const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]);
         wsSummary['!cols'] = autoCols(summaryHeaders);
         XLSX.utils.book_append_sheet(wb, wsSummary, 'Tổng hợp');

         const wsDetail = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
         wsDetail['!cols'] = autoCols(detailHeaders);
         XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi tiết hàng hóa');

         const wsRaw = XLSX.utils.aoa_to_sheet([rawHeaders, ...rawRows]);
         wsRaw['!cols'] = autoCols(rawHeaders);
         XLSX.utils.book_append_sheet(wb, wsRaw, 'Dữ liệu gốc');

         const fileRange = `${fromDate.replace(/-/g, '')}_${toDate.replace(/-/g, '')}`;
         XLSX.writeFile(wb, `HoaDonDo_MatBao_${fileRange}.xlsx`);
         alert(`Đã xuất ${invoices.length} hóa đơn đỏ (khoảng ${formatDateRaw(fromDate)} - ${formatDateRaw(toDate)}).`);
      } catch (err) {
         console.error('Lỗi xuất Excel hóa đơn đỏ Mắt Bão:', err);
         alert(err.message || 'Không xuất được Excel hóa đơn đỏ từ Mắt Bão.');
      } finally {
         setExportingMatBaoExcel(false);
      }
   };

   const handleConfirmThongBao = async (r) => {
      if (!window.confirm(`Bạn có chắc chắn muốn chuyển thông báo ${r.mahd} thành hóa đơn chính thức không?`)) return;

      try {
         const { data: recentHD } = await supabase.from('tbl_hd').select('mahd').order('mahd', { ascending: false }).limit(1);
         let nextNum = 1;
         if (recentHD && recentHD.length > 0 && recentHD[0].mahd) {
            const numPart = recentHD[0].mahd.replace(/\D/g, '');
            if (!isNaN(parseInt(numPart, 10))) nextNum = parseInt(numPart, 10) + 1;
         }
         const newMaHD = `HD${String(nextNum).padStart(5, '0')}`;

         const localNow = createLocalDateTime();
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         const cashier = auth.user?.username || auth.user?.tennv || 'Thu Ngân';

         const insertData = {
            mahd: newMaHD,
            ngaylap: localNow,
            mahv: r.mahv,
            tenlop: r.tenlop,
            ngaybatdau: r.ngaybatdau,
            ngayketthuc: r.ngayketthuc,
            manv: auth.user?.manv || '',
            hocphi: r.hocphi,
            giamhocphi: r.giamhocphi,
            tongcong: r.tongcong,
            dadong: r.tongcong,
            conno: '0',
            hinhthuc: r.hinhthuc,
            ghichu: r.ghichu,
            phuthu: r.phuthu,
            daxoa: null,
            malop: r.malop,
            thoiluong: r.thoiluong,
            sobuoihoc: r.sobuoihoc,
            tiennghiphep: r.tiennghiphep,
            trutienan: r.trutienan,
            trutiendangoai: r.trutiendangoai,
            sobuoinghiphep: r.sobuoinghiphep,
            nhanvien: cashier
         };

         const { error: insertErr } = await supabase.from('tbl_hd').insert([insertData]);
         if (insertErr) throw insertErr;

         const { error: updateErr } = await supabase.from('tbl_thongbao').update({ daxoa: 'Đã xác nhận' }).eq('mahd', r.mahd);
         if (updateErr) throw updateErr;

         insertLog(`[XÁC NHẬN THÔNG BÁO] Mã TB: ${r.mahd} -> Hóa đơn: ${newMaHD}`);
         alert('Tạo hóa đơn thành công! Hệ thống đang xuất ảnh...');
         triggerDownloadInvoice({ ...insertData, mahv: r.mahv, tenhv: hvMap[r.mahv]?.tenhv || r.tenhv, sdt: hvMap[r.mahv]?.sdt || r.sdt, dadong: r.tongcong, conno: '0' });
         fetchData();
         fetchBalances();
      } catch (err) {
         console.error(err);
         alert('Lỗi xác nhận thông báo: ' + err.message);
      }
   };

   const handleSavePhieu = async (e) => {
      e.preventDefault();
      const codeType = addPhieuModal.type === 'Thu' ? 'PT' : 'PC';
      const maphieuchi = await generateId('tbl_phieuchi', 'maphieuchi', codeType, 4);

      const finalMota = phieuData.nguoinhan ? `[Người giao dịch: ${phieuData.nguoinhan}] ${phieuData.mota}` : phieuData.mota;

      const now = new Date();
      const localNow = new Date(now - now.getTimezoneOffset() * 60000).toISOString().replace('Z', '+07:00');

      const { error } = await supabase.from('tbl_phieuchi').insert([{
         maphieuchi: maphieuchi,
         ngaylap: localNow,
         hangmucchi: phieuData.hangmucchi,
         mota: finalMota,
         chiphi: pCur(phieuData.chiphi).toString(),
         manv: phieuData.manv || null,
         loaiphieu: addPhieuModal.type,
         hinhthuc: phieuData.hinhthuc
      }]);

      if (!error) {
         const detailDesc = `[${addPhieuModal.type === 'Thu' ? 'PHIẾU THU' : 'PHIẾU CHI'}] Mã: ${maphieuchi} | Hạng mục: ${phieuData.hangmucchi} | Giá trị: ${fCur(phieuData.chiphi)} | Người GD: ${phieuData.nguoinhan || '_'}`;
         insertLog(detailDesc);
         setAddPhieuModal({ isOpen: false, type: 'Chi' });
         alert(`Tạo phiếu ${addPhieuModal.type} thành công!`);
         setTimeout(() => {
            fetchData();
            fetchBalances();
         }, 300);
      } else {
         alert('Lỗi tạo phiếu: ' + error.message);
      }
   };

   const handleOpenBatchImport = () => {
      setBatchImportData({
         nhacungcap: '',
         hinhthuc: walletsConfig.length > 0 ? walletsConfig[0].name : 'Tiền mặt',
         manv: currentUser?.manv || '',
         rows: [{ id: Date.now(), mahang: '', soluongThem: '', gianhap: '' }]
      });
      setIsBatchImportOpen(true);
   };

   const handleRowChange = (id, field, val) => {
      setBatchImportData(prev => ({
         ...prev,
         rows: prev.rows.map(r => r.id === id ? { ...r, [field]: val } : r)
      }));
   };

   const handleAddRow = () => {
      setBatchImportData(prev => ({
         ...prev,
         rows: [...prev.rows, { id: Date.now(), mahang: '', soluongThem: '', gianhap: '' }]
      }));
   };

   const handleRemoveRow = (id) => {
      setBatchImportData(prev => ({
         ...prev,
         rows: prev.rows.filter(r => r.id !== id)
      }));
   };

   const handleSaveBatchImport = async (e) => {
      e.preventDefault();
      const localNow = new Date(new Date() - new Date().getTimezoneOffset() * 60000).toISOString();
      const validRows = batchImportData.rows.filter(r => r.mahang && parseInt(r.soluongThem) > 0);

      if (validRows.length === 0) {
         alert('Vui lòng chọn ít nhất 1 mặt hàng với số lượng > 0!');
         return;
      }

      const { data: recentNK } = await supabase.from('tbl_nhapkho').select('manhapkho').order('manhapkho', { ascending: false }).limit(1);
      let nextNum = 1;
      if (recentNK && recentNK.length > 0 && recentNK[0].manhapkho) {
         const numPart = recentNK[0].manhapkho.replace(/\D/g, '');
         if (!isNaN(parseInt(numPart, 10))) nextNum = parseInt(numPart, 10) + 1;
      }

      for (let i = 0; i < validRows.length; i++) {
         const row = validRows[i];
         const spRaw = productList.find(p => p.mahang === row.mahang);

         const rawSoluongThem = parseInt(row.soluongThem) || 0;
         const oldQty = parseInt(spRaw?.soluong) || 0;
         const totalQuantity = oldQty + rawSoluongThem;

         let rawGianhap = row.gianhap.toString().replace(/,/g, '');
         if (!rawGianhap) rawGianhap = (spRaw?.gianhap || 0).toString();

         const thanhtien = (rawSoluongThem * parseInt(rawGianhap || 0)).toString();
         const newMaNK = `NK${String(nextNum + i).padStart(5, '0')}`;

         await supabase.from('tbl_hanghoa').update({
            soluong: totalQuantity,
            gianhap: rawGianhap
         }).eq('mahang', row.mahang);

         await supabase.from('tbl_nhapkho').insert([{
            manhapkho: newMaNK,
            ngaynhap: localNow,
            mahang: row.mahang,
            gianhap: rawGianhap,
            soluong: rawSoluongThem,
            thanhtien: thanhtien,
            manv: batchImportData.manv || null,
            nhacungcap: batchImportData.nhacungcap || '',
            hinhthuc: batchImportData.hinhthuc || (walletsConfig.length > 0 ? walletsConfig[0].name : 'Tiền mặt')
         }]);
      }

      const logDesc = `[NHẬP KHO LOẠT] ${validRows.length} mặt hàng | Tổng trị giá: ${fCur(validRows.reduce((sum, r) => sum + (parseInt(r.soluongThem) * pCur(r.gianhap)), 0))} | NCC: ${batchImportData.nhacungcap || '_'}`;
      insertLog(logDesc);

      setIsBatchImportOpen(false);
      fetchData();

      const { data: hhs } = await supabase.from('tbl_hanghoa').select('*');
      setProductList((hhs || []).filter(h => h.daxoa !== 'Đã Xóa'));
   };

   const handleDelete = (idField, idVal, table) => {
      setDeletePassword('');
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận xoá bản ghi',
         message: `Bạn có chắc muốn chuyển bản ghi [${idVal}] vào thùng rác không? Dữ liệu thống kê thu chi trước đó có thể bị biến động.`,
         actionType: 'DELETE',
         payload: { idField, idVal, table }
      });
   };

   const renderContent = () => {
      let filteredData = [...data];
      if (searchTerm) {
         const lowerQ = searchTerm.toLowerCase();
         filteredData = filteredData.filter(item => {
            // Check raw data
            const rawMatch = JSON.stringify(item).toLowerCase().includes(lowerQ);
            if (rawMatch) return true;

            // Tab-specific name search
            if (activeSubTab === 'hoadon') {
               const studentName = (hvMap[item.mahv]?.tenhv || '').toLowerCase();
               if (studentName.includes(lowerQ)) return true;

            } else if (activeSubTab === 'nhapkho') {
               const productName = (hhMap[item.mahang] || '').toLowerCase();
               if (productName.includes(lowerQ)) return true;
            } else if (activeSubTab === 'phieuchi') {
               const operatorName = (nvMap[item.manv] || '').toLowerCase();
               if (operatorName.includes(lowerQ)) return true;
            } else if (activeSubTab === 'doanhthudukien') {
               const studentName = (hvMap[item.mahv]?.tenhv || '').toLowerCase();
               if (studentName.includes(lowerQ)) return true;
            } else if (activeSubTab === 'billhang' || activeSubTab === 'billhanghoa') {
               const studentName = (hvMap[item.mahv]?.tenhv || '').toLowerCase();
               const productName = (hhMap[item.mahang] || '').toLowerCase();
               if (studentName.includes(lowerQ) || productName.includes(lowerQ)) return true;
            }

            return false;
         });
      }
      if (hinhThucFilter) {
         filteredData = filteredData.filter(item => {
            const val = item.hinhthuc || item.Hinhthuc;
            return val && val.toLowerCase() === hinhThucFilter.toLowerCase();
         });
      }

      if (activeSubTab === 'phieuchi' && loaiPhieuFilter) {
         filteredData = filteredData.filter(item => {
            const lp = item.loaiphieu || 'Chi';
            return lp === loaiPhieuFilter;
         });
      }

      if (sortConfig.key) {
         filteredData.sort((a, b) => {
            const isDelA = isDeleted(a);
            const isDelB = isDeleted(b);
            if (isDelA !== isDelB) return isDelA ? 1 : -1;

            let aVal = a[sortConfig.key];
            let bVal = b[sortConfig.key];

            if (sortConfig.key === 'maphieuchi' || sortConfig.key === 'mabill' || sortConfig.key === 'manhapkho') {
               aVal = String(aVal || '').toLowerCase();
               bVal = String(bVal || '').toLowerCase();
            } else if (sortConfig.key === 'ngaylap' || sortConfig.key === 'ngaynhap') {
               aVal = new Date(aVal || 0).getTime();
               bVal = new Date(bVal || 0).getTime();
            } else if (sortConfig.key === 'mahv') {
               // Try to extract name or fallback
               aVal = String(a.tenhv || a.mahv?.tenhv || a.mahv || '').toLowerCase();
               bVal = String(b.tenhv || b.mahv?.tenhv || b.mahv || '').toLowerCase();
            } else if (sortConfig.key === 'mahd') {
               aVal = parseInt(String(a.mahd || '').replace(/\D/g, '') || '0');
               bVal = parseInt(String(b.mahd || '').replace(/\D/g, '') || '0');
            } else if (sortConfig.key === 'chiphi' || sortConfig.key === 'tongcong' || sortConfig.key === 'dadong') {
               aVal = pCur(aVal);
               bVal = pCur(bVal);
            } else {
               if (typeof aVal === 'string') aVal = aVal.toLowerCase();
               if (typeof bVal === 'string') bVal = bVal.toLowerCase();
            }

            if (aVal < bVal) return sortConfig.direction === 'ascending' ? -1 : 1;
            if (aVal > bVal) return sortConfig.direction === 'ascending' ? 1 : -1;
            return 0;
         });
      }

      if (loading) return <div className="fm-msg p-5 text-center text-muted">Đang trích xuất dữ liệu tài chính...</div>;
      if (filteredData.length === 0) return <div className="fm-msg p-5 text-center text-muted">Không tìm thấy bản ghi chứng từ nào.</div>;

      switch (activeSubTab) {
         case 'phieuchi':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('maphieuchi')} style={{ cursor: 'pointer', userSelect: 'none' }}>Mã Phiếu <SortIcon columnKey="maphieuchi" /></th>
                              <th>Loại</th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày Giao Dịch <SortIcon columnKey="ngaylap" /></th>
                              <th>Người Lập</th>
                              <th>Hạng Mục</th>
                              <th>Mô tả / Ghi chú</th>
                              <th>Hình thức</th>
                              <th className="text-right" onClick={() => requestSort('chiphi')} style={{ cursor: 'pointer', userSelect: 'none' }}>Giá Trị (VNĐ) <SortIcon columnKey="chiphi" /></th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.maphieuchi} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : {}}>
                                    <td className="fm-code font-semibold text-primary" style={deleted ? { color: '#64748b' } : {}}>{r.maphieuchi}</td>
                                    <td><span className={`fm-badge ${r.loaiphieu === 'Thu' ? 'bg-success' : 'bg-warning'}`}>{r.loaiphieu || 'Chi'}</span></td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td>{nvMap[r.manv] || r.manv || '_'}</td>
                                    <td className="font-medium">{r.hangmucchi}</td>
                                    <td className="fm-desc">{r.mota}</td>
                                    <td>{r.hinhthuc}</td>
                                    <td className="text-right font-bold" style={{ color: r.loaiphieu === 'Thu' ? '#16a34a' : '#dc2626' }}>
                                       {r.loaiphieu === 'Thu' ? '+' : '-'}{fCur(r.chiphi)}
                                    </td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted && (
                                          <>
                                             <button title="In chứng từ" className="btn-blue" onClick={() => handlePrint(r)}><Printer size={16} /></button>
                                             <button title="Sửa chứng từ" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleOpenEditPhieu(r)}><Edit2 size={16} /></button>
                                             <button title="Huỷ chứng từ" onClick={() => handleDelete('maphieuchi', r.maphieuchi, 'tbl_phieuchi')}><Trash2 size={16} /></button>
                                          </>
                                       )}
                                       {deleted && <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444', textTransform: 'uppercase' }}>Đã Xóa</span>}
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>

                  {/* Card View for Mobile */}
                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.maphieuchi} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : {}}>
                              <div className="fm-card-header">
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : {}}>{r.maphieuchi}</span>
                                 <span className={`fm-badge ${r.loaiphieu === 'Thu' ? 'bg-success' : 'bg-warning'}`}>{r.loaiphieu || 'Chi'}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Ngày:</span> <span>{formatDate(r.ngaylap)}</span></div>
                                 <div className="fm-card-row"><span>Hạng mục:</span> <span className="font-medium">{r.hangmucchi}</span></div>
                                 <div className="fm-card-row"><span>Người lập:</span> <span>{nvMap[r.manv] || r.manv}</span></div>
                                 <div className="fm-card-row price-row">
                                    <span>Giá trị:</span>
                                    <strong className={r.loaiphieu === 'Thu' ? 'text-success' : 'text-danger'}>
                                       {r.loaiphieu === 'Thu' ? '+' : '-'}{fCur(r.chiphi)}
                                    </strong>
                                 </div>
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-blue-sm" style={{ background: '#6366f1' }} onClick={() => handlePrint(r)}><Printer size={16} /> In</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleOpenEditPhieu(r)}><Edit2 size={14} /> Sửa</button>
                                          <button className="btn-danger-sm" onClick={() => handleDelete('maphieuchi', r.maphieuchi, 'tbl_phieuchi')}><Trash2 size={16} /> Xóa</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </>
            );

         case 'hoadon':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('mahd')} style={{ cursor: 'pointer', userSelect: 'none' }}>Số phiếu <SortIcon columnKey="mahd" /></th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày lập <SortIcon columnKey="ngaylap" /></th>
                              <th onClick={() => requestSort('mahv')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tên học sinh <SortIcon columnKey="mahv" /></th>
                              <th>Tên lớp</th>
                              <th>Người lập</th>
                              <th>Thời lượng</th>
                              <th>Hình thức</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Cộng <SortIcon columnKey="tongcong" /></th>
                              <th className="text-right">Giảm Học Phí</th>
                              <th className="text-right" onClick={() => requestSort('dadong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Đã Đóng <SortIcon columnKey="dadong" /></th>
                              <th className="text-right">Phụ thu</th>
                              <th className="text-right">Nợ Cấn Trừ</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.mahd} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : (r.dasua ? { background: '#fff7ed' } : {})}>
                                    <td className="fm-code font-semibold" style={deleted ? { color: '#64748b' } : {}}>
                                       <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}>
                                          <span>{r.mahd}</span>
                                          {r.daxuathddo && (
                                             <span style={{ fontSize: '0.68rem', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '1px 5px', borderRadius: '4px', fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                <FileCheck2 size={11} /> ĐÃ XUẤT HĐ
                                             </span>
                                          )}
                                       </div>
                                    </td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td className="font-semibold text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</td>
                                    <td>{r.tenlop}</td>
                                    <td>{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</td>
                                    <td>{r.thoiluong ? `${r.thoiluong}` : '_'}</td>
                                    <td>{r.hinhthuc}</td>
                                    <td className="text-right">{fCur(r.tongcong)}</td>
                                    <td className="text-right font-bold" style={{ color: '#f97316' }}>{pCur(r.giamhocphi) > 0 ? `-${fCur(r.giamhocphi)}` : ''}</td>
                                    <td className="text-right font-bold text-success">{fCur(r.dadong)}</td>
                                    <td className="text-right font-bold" style={{ color: '#6366f1' }}>{pCur(r.thukhac) > 0 ? `+${fCur(r.thukhac)}` : ''}</td>
                                    <td className="text-right font-bold text-danger">{fCur(r.conno) !== '0' ? fCur(r.conno) : ''}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <>
                                             <button title={r.daxuathddo ? "Đã xuất HĐ đỏ (Bấm để xuất lại/xem)" : "Xuất HĐ đỏ (Mắt Bão)"} style={{ background: r.daxuathddo ? '#15803d' : '#dc2626', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleOpenMatbaoModal(r)}><FileCheck2 size={16} /></button>
                                             <button title="In phiếu" className="btn-blue" onClick={() => handlePrintHoaDon(r)}><Printer size={16} /></button>
                                             <button title="Sửa phiếu thu" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleOpenEditInvoice(r)}><Edit2 size={16} /></button>
                                             <button title="Tải ảnh Hóa Đơn" onClick={() => { const hv = hvMap[r.mahv] || {}; triggerDownloadInvoice({ ...r, tenhv: hv.tenhv, sdt: hv.sdt, nhanvien: nvMap[r.manv] || r.nhanvien }); }} style={{ color: '#0284c7', border: 'none', background: 'none', cursor: 'pointer', padding: '4px' }}><DownloadCloud size={16} /></button>
                                             <button title="Hủy phiếu thu" onClick={() => handleDelete('mahd', r.mahd, 'tbl_hd')}><Trash2 size={16} /></button>
                                          </>
                                       ) : (
                                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444' }}>ĐÃ XÓA</span>
                                       )}
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>

                  {/* Card View for Mobile */}
                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.mahd} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : (r.dasua ? { border: '1px solid #fb923c', background: '#fff7ed' } : {})}>
                              <div className="fm-card-header">
                                 <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span className="fm-card-code" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</span>
                                    {r.daxuathddo && (
                                       <span style={{ fontSize: '0.68rem', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '1px 5px', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                                          <FileCheck2 size={11} /> ĐÃ XUẤT HĐ
                                       </span>
                                    )}
                                 </div>
                                 <span className="text-muted">{formatDateRaw(r.ngaylap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Học sinh:</span> <strong className="text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Nhân viên:</span> <strong className="text-slate-600">{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Kết thúc:</span> <span>{r.ngayketthuc || '_'}</span></div>
                                 <div className="fm-card-row">
                                    <span>Tổng cộng:</span>
                                    <strong className="text-slate-800">{fCur(r.tongcong)} ₫</strong>
                                 </div>
                                 {pCur(r.giamhocphi) > 0 && (
                                    <div className="fm-card-row">
                                       <span>Giảm học phí:</span>
                                       <strong style={{ color: '#f97316' }}>-{fCur(r.giamhocphi)} ₫</strong>
                                    </div>
                                 )}
                                 <div className="fm-card-row price-row">
                                    <span>Đã đóng:</span>
                                    <strong className="text-success">{fCur(r.dadong)} ₫</strong>
                                 </div>
                                 {pCur(r.thukhac) > 0 && (
                                    <div className="fm-card-row">
                                       <span>Phụ thu:</span>
                                       <strong style={{ color: '#6366f1' }}>+{fCur(r.thukhac)} ₫</strong>
                                    </div>
                                 )}
                                 {pCur(r.conno) > 0 && (
                                    <div className="fm-card-row"><span>Còn nợ:</span> <strong className="text-danger">{fCur(r.conno)} ₫</strong></div>
                                 )}
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-danger-sm" style={{ background: r.daxuathddo ? '#15803d' : '#dc2626', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleOpenMatbaoModal(r)}><FileCheck2 size={14} /> {r.daxuathddo ? 'Đã Xuất' : 'HĐ Đỏ'}</button>
                                          <button className="btn-blue-sm" style={{ background: '#6366f1' }} onClick={() => handlePrintHoaDon(r)}><Printer size={16} /> In</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleOpenEditInvoice(r)}><Edit2 size={14} /> Sửa</button>
                                          <button className="btn-blue-sm" style={{ background: '#0284c7', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => { const hv = hvMap[r.mahv] || {}; triggerDownloadInvoice({ ...r, tenhv: hv.tenhv, sdt: hv.sdt, nhanvien: nvMap[r.manv] || r.nhanvien }); }}><DownloadCloud size={14} /> Tải Ảnh</button>
                                          <button className="btn-danger-sm" onClick={() => handleDelete('mahd', r.mahd, 'tbl_hd')}><Trash2 size={16} /> Hủy</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </>
            );
         case 'doanhthudukien':
            return (
               <>
                  <div style={{
                     display: 'flex',
                     alignItems: 'center',
                     gap: '12px',
                     background: 'linear-gradient(135deg, #f0fdfa 0%, #e6fffa 100%)',
                     border: '1px solid #99f6e4',
                     borderRadius: '10px',
                     padding: '12px 16px',
                     marginBottom: '16px',
                     color: '#0f766e',
                     fontSize: '0.88rem',
                     lineHeight: 1.5,
                     boxShadow: '0 1px 3px rgba(15, 118, 110, 0.05)'
                  }}>
                     <Clock size={22} style={{ flexShrink: 0, color: '#0d9488' }} />
                     <div>
                        <strong style={{ color: '#115e59', fontSize: '0.92rem' }}>Dòng tiền tương lai:</strong> Tab Doanh thu dự kiến không giới hạn theo thời gian. Mỗi học sinh chỉ hiển thị thông báo học phí mới nhất (thông báo mới sẽ đè lên thông báo cũ). Khoản dự kiến sẽ tự động biến mất khi học sinh hoàn tất đóng biên lai thu học phí hoặc được xác nhận tạo hóa đơn.
                     </div>
                  </div>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('mahd')} style={{ cursor: 'pointer', userSelect: 'none' }}>Số thông báo <SortIcon columnKey="mahd" /></th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày lập <SortIcon columnKey="ngaylap" /></th>
                              <th onClick={() => requestSort('mahv')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tên học sinh <SortIcon columnKey="mahv" /></th>
                              <th>Tên lớp</th>
                              <th>Người lập</th>
                              <th>Thời lượng</th>
                              <th>Hình thức</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Cộng <SortIcon columnKey="tongcong" /></th>
                              <th className="text-right">Giảm Học Phí</th>
                              <th className="text-right">Còn Dự Kiến</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.mahd} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : {}}>
                                    <td className="fm-code font-semibold" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td className="font-semibold text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</td>
                                    <td>{r.tenlop}</td>
                                    <td>{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</td>
                                    <td>{r.thoiluong || '_'}</td>
                                    <td>{r.hinhthuc}</td>
                                    <td className="text-right">{fCur(r.tongcong)}</td>
                                    <td className="text-right font-bold" style={{ color: '#f97316' }}>{pCur(r.giamhocphi) > 0 ? `-${fCur(r.giamhocphi)}` : ''}</td>
                                    <td className="text-right font-bold" style={{ color: '#0f766e' }}>{fCur(r.conno || r.tongcong)}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <>
                                             <button title="Tải thông báo (PNG/Ảnh)" onClick={() => { const hv = hvMap[r.mahv] || {}; triggerDownloadNotice({ ...r, tenhv: hv.tenhv, sdt: hv.sdt, nhanvien: nvMap[r.manv] || r.nhanvien }); }} style={{ color: '#0284c7', border: 'none', background: 'none', cursor: 'pointer', padding: '4px' }}><DownloadCloud size={18} /></button>
                                             <button title="Xác nhận tạo hóa đơn" onClick={() => handleConfirmThongBao(r)} style={{ color: '#10b981', border: 'none', background: 'none', cursor: 'pointer', padding: '4px' }}><CheckCircle2 size={18} /></button>
                                             <button title="Xóa thông báo dự kiến" onClick={() => handleDelete('mahd', r.mahd, 'tbl_thongbao')} style={{ color: '#ef4444', border: 'none', background: 'none', cursor: 'pointer', padding: '4px' }}><Trash2 size={16} /></button>
                                          </>
                                       ) : (
                                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444' }}>ĐÃ XÓA</span>
                                       )}
                                    </td>
                                 </tr>
                              )
                           })}
                        </tbody>
                     </table>
                  </div>

                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.mahd} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : { border: '1px solid #99f6e4', background: '#f0fdfa' }}>
                              <div className="fm-card-header">
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</span>
                                 <span className="text-muted">{formatDateRaw(r.ngaylap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Học sinh:</span> <strong className="text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Nhân viên:</span> <strong className="text-slate-600">{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Thời lượng:</span> <span>{r.thoiluong || '_'}</span></div>
                                 <div className="fm-card-row">
                                    <span>Tổng cộng:</span>
                                    <strong className="text-slate-800">{fCur(r.tongcong)} ₫</strong>
                                 </div>
                                 {pCur(r.giamhocphi) > 0 && (
                                    <div className="fm-card-row">
                                       <span>Giảm học phí:</span>
                                       <strong style={{ color: '#f97316' }}>-{fCur(r.giamhocphi)} ₫</strong>
                                    </div>
                                 )}
                                 <div className="fm-card-row price-row">
                                    <span>Còn dự kiến:</span>
                                    <strong style={{ color: '#0f766e' }}>{fCur(r.conno || r.tongcong)} ₫</strong>
                                 </div>
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-blue-sm" style={{ background: '#0284c7', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => { const hv = hvMap[r.mahv] || {}; triggerDownloadNotice({ ...r, tenhv: hv.tenhv, sdt: hv.sdt, nhanvien: nvMap[r.manv] || r.nhanvien }); }}><DownloadCloud size={14} /> Tải TB</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleConfirmThongBao(r)}><CheckCircle2 size={14} /> Xác nhận</button>
                                          <button className="btn-danger-sm" onClick={() => handleDelete('mahd', r.mahd, 'tbl_thongbao')}><Trash2 size={16} /> Xóa</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        )
                     })}
                  </div>
               </>
            );
         case 'nhapkho':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th>Tracking Kho</th>
                              <th>Ngày Nhập</th>
                              <th>Mã & Tên Hàng Hoá</th>
                              <th>Nhà Cung Cấp</th>
                              <th>Nhân Viên Nhập</th>
                              <th>Hình thức</th>
                              <th className="text-center">Số Lượng</th>
                              <th className="text-right">Giá Nhập</th>
                              <th className="text-right">Tổng Giá Trị Nhập</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.manhapkho} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : {}}>
                                    <td className="fm-code font-semibold text-warning" style={deleted ? { color: '#64748b' } : {}}>{r.manhapkho}</td>
                                    <td>{formatDate(r.ngaynhap)}</td>
                                    <td className="font-semibold text-primary">{hhMap[r.mahang] || r.mahang}</td>
                                    <td>{r.nhacungcap || '_'}</td>
                                    <td>{nvMap[r.manv] || r.manv}</td>
                                    <td>{r.hinhthuc}</td>
                                    <td className="text-center font-bold">+{r.soluong}</td>
                                    <td className="text-right">{fCur(r.gianhap)}</td>
                                    <td className="text-right font-bold text-danger">-{fCur(r.thanhtien)}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <button title="Hủy biên lai nhập" onClick={() => handleDelete('manhapkho', r.manhapkho, 'tbl_nhapkho')}><Trash2 size={16} /></button>
                                       ) : (
                                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444' }}>ĐÃ XÓA</span>
                                       )}
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>

                  {/* Card View for Mobile */}
                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.manhapkho} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : {}}>
                              <div className="fm-card-header">
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : { color: '#f59e0b' }}>{r.manhapkho}</span>
                                 <span className="text-muted">{formatDateRaw(r.ngaynhap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Sản phẩm:</span> <strong className="text-primary">{hhMap[r.mahang] || r.mahang}</strong></div>
                                 <div className="fm-card-row"><span>Số lượng:</span> <strong className="text-success">+{r.soluong}</strong></div>
                                 <div className="fm-card-row price-row">
                                    <span>Tổng tiền nhập:</span>
                                    <strong className="text-danger">-{fCur(r.thanhtien)} ₫</strong>
                                 </div>
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <button className="btn-danger-sm" onClick={() => handleDelete('manhapkho', r.manhapkho, 'tbl_nhapkho')}><Trash2 size={16} /> Hủy nhập</button>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </>
            );
         case 'billhanghoa':
         case 'billhang':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('mabill')} style={{ cursor: 'pointer', userSelect: 'none' }}>Mã Bill <SortIcon columnKey="mabill" /></th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày Bán <SortIcon columnKey="ngaylap" /></th>
                              <th onClick={() => requestSort('mahv')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tên Học Sinh <SortIcon columnKey="mahv" /></th>
                              <th>Tên Lớp</th>
                              <th>Danh Mục Sp</th>
                              <th>Chiết Khấu</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Thu <SortIcon columnKey="tongcong" /></th>
                              <th className="text-right">Đã Đóng</th>
                              <th className="text-right">Còn Nợ</th>
                              <th className="text-right">Biên Lợi Nhuận</th>
                              <th>Hình thức</th>
                              <th>Người Bán</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.mabill} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : (r.dasua ? { background: '#fff7ed' } : {})}>
                                    <td className="fm-code font-semibold text-success" style={deleted ? { color: '#64748b' } : {}}>{r.mabill}</td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td className="font-medium">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || 'Khách vãng lai'}</td>
                                    <td>{hvMap[r.mahv]?.tenlop || r.tenlop || '_'}</td>
                                    <td className="fm-desc" style={{ maxWidth: '220px' }}>
                                       {(function () {
                                          if (!r.hanghoa) return '';
                                          if (r.hanghoa.includes('Tên Hàng')) {
                                             const parsed = parseNoidung(r.hanghoa);
                                             return parsed.rows.map(row => `${row[1]} (x${row[3]})`).join('; ');
                                          }
                                          return r.hanghoa;
                                       })()}
                                    </td>
                                    <td>{fCur(r.chietkhau)}</td>
                                    <td className="text-right font-bold text-success">+{fCur(r.tongcong)}</td>
                                    <td className="text-right font-bold text-success">{fCur(r.dadong || r.tongcong)}</td>
                                    <td className="text-right font-bold text-danger">{fCur(r.conno || 0) !== '0' ? fCur(r.conno || 0) : ''}</td>
                                    <td className="text-right font-bold text-primary">{fCur(r.loinhuan)}</td>
                                    <td>{r.hinhthuc}</td>
                                    <td>{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <>
                                             <button title="In bill hàng" className="btn-blue" onClick={() => handlePrintBill(r)}><Printer size={16} /></button>
                                             <button title="Sửa bill hàng" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleOpenEditBill(r)}><Edit2 size={16} /></button>
                                             <button title="Hủy bill hàng POS" onClick={() => handleDelete('mabill', r.mabill, 'tbl_billhanghoa')}><Trash2 size={16} /></button>
                                          </>
                                       ) : (
                                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444' }}>ĐÃ XÓA</span>
                                       )}
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>

                  {/* Card View for Mobile */}
                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.mabill} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : (r.dasua ? { border: '1px solid #fb923c', background: '#fff7ed' } : {})}>
                              <div className="fm-card-header">
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : { color: '#10b981' }}>{r.mabill}</span>
                                 <span className="text-muted">{formatDateRaw(r.ngaylap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Khách hàng:</span> <strong className="text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || 'Khách vãng lai'}</strong></div>
                                 <div className="fm-card-row"><span>Tên lớp:</span> <strong>{hvMap[r.mahv]?.tenlop || r.tenlop || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Người bán:</span> <strong className="text-slate-600">{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</strong></div>
                                 <div className="fm-card-row">
                                    <span>Hàng hóa:</span>
                                    <span className="text-slate-600">
                                       {(function () {
                                          if (!r.hanghoa) return '0 loại SP';
                                          if (!r.hanghoa.includes('Tên Hàng')) return r.hanghoa;
                                          const parsed = parseNoidung(r.hanghoa);
                                          return parsed.rows.map(row => `${row[1]} (x${row[3]})`).join('; ');
                                       })()}
                                    </span>
                                 </div>
                                 <div className="fm-card-row price-row">
                                    <span>Tổng thu:</span>
                                    <strong className="text-success">+{fCur(r.tongcong)} ₫</strong>
                                 </div>
                                 <div className="fm-card-row">
                                    <span>Đã đóng:</span>
                                    <strong className="text-success">+{fCur(r.dadong || r.tongcong)} ₫</strong>
                                 </div>
                                 {pCur(r.conno || 0) > 0 && (
                                    <div className="fm-card-row">
                                       <span>Còn nợ:</span>
                                       <strong className="text-danger">{fCur(r.conno || 0)} ₫</strong>
                                    </div>
                                 )}
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-blue-sm" style={{ background: '#6366f1' }} onClick={() => handlePrintBill(r)}><Printer size={16} /> In</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleOpenEditBill(r)}><Edit2 size={14} /> Sửa</button>
                                          <button className="btn-danger-sm" onClick={() => handleDelete('mabill', r.mabill, 'tbl_billhanghoa')}><Trash2 size={16} /> Hủy</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </>
            );

         case 'phieuluong':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('maphieuluong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Mã Phiếu <SortIcon columnKey="maphieuluong" /></th>
                              <th onClick={() => requestSort('thang')} style={{ cursor: 'pointer', userSelect: 'none' }}>Kỳ Lương <SortIcon columnKey="thang" /></th>
                              <th>Mã NV</th>
                              <th>Tên Nhân Viên</th>
                              <th>Chức Vụ</th>
                              <th className="text-right">T.Thu Nhập</th>
                              <th className="text-right">T.Khấu Trừ</th>
                              <th className="text-right" onClick={() => requestSort('thucnhan')} style={{ cursor: 'pointer', userSelect: 'none' }}>Thực Nhận (VNĐ) <SortIcon columnKey="thucnhan" /></th>
                              <th>Hình thức</th>
                              <th>Trạng thái</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.maphieuluong || r.id} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : {}}>
                                    <td className="fm-code font-semibold text-primary" style={deleted ? { color: '#64748b' } : {}}>{r.maphieuluong || r.id}</td>
                                    <td><span className="font-bold">{r.thang}</span></td>
                                    <td>{r.manv}</td>
                                    <td className="font-bold text-slate-800">{r.tennv}</td>
                                    <td>{r.chucvu}</td>
                                    <td className="text-right font-semibold" style={{ color: '#16a34a' }}>{fCur(r.tongthunhap)}</td>
                                    <td className="text-right font-semibold" style={{ color: '#dc2626' }}>{fCur(r.tongkhautru)}</td>
                                    <td className="text-right font-bold text-primary" style={{ fontSize: '1.05rem' }}>{fCur(r.thucnhan)}</td>
                                    <td>{r.hinhthuc || 'Tiền mặt'}</td>
                                    <td>
                                       {r.trangthai === 'Đã chi' ? (
                                          <span className="fm-status-badge status-success">
                                             <CheckCircle2 size={13} /> Đã chi
                                          </span>
                                       ) : (
                                          <span className="fm-status-badge status-pending">
                                             <Clock size={13} /> Chờ duyệt
                                          </span>
                                       )}
                                    </td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.4rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted && (
                                          <>
                                             <button title="Xem chi tiết phiếu lương" className="fm-action-btn btn-view" onClick={() => setViewSalarySlipModal({ isOpen: true, item: r })}>
                                                <Eye size={15} />
                                             </button>
                                             <button title="Sửa phiếu lương (số tiền, hình thức, kỳ lương)" className="fm-action-btn btn-edit" onClick={() => openEditSalaryModal(r)}>
                                                <Edit2 size={15} />
                                             </button>
                                             <button title="In phiếu lương PDF" className="fm-action-btn btn-print" style={{ background: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', padding: '0.4rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }} onClick={() => handlePrintLuong(r)}>
                                                <Printer size={15} />
                                             </button>
                                             {r.trangthai !== 'Đã chi' && (
                                                <button
                                                   title="Duyệt chi lương"
                                                   className="fm-action-btn btn-approve"
                                                   onClick={() => setApproveSalaryModal({ isOpen: true, item: r, wallet: r.hinhthuc || (walletsConfig[0]?.name || 'Tiền mặt') })}
                                                >
                                                   <CheckCircle2 size={15} />
                                                </button>
                                             )}
                                             <button title="Huỷ / Xóa phiếu" className="fm-action-btn btn-delete" onClick={() => handleDelete(r.maphieuluong ? 'maphieuluong' : 'id', r.maphieuluong || r.id, 'tbl_luong')}>
                                                <Trash2 size={15} />
                                             </button>
                                          </>
                                       )}
                                       {deleted && <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444', textTransform: 'uppercase' }}>Đã Xóa</span>}
                                    </td>
                                 </tr>
                              );
                           })}
                        </tbody>
                     </table>
                  </div>

                  {/* Card View for Mobile */}
                  <div className="fm-card-list">
                     {filteredData.map(r => {
                        const deleted = isDeleted(r);
                        return (
                           <div key={r.maphieuluong || r.id} className="fm-card" style={deleted ? { opacity: 0.6, background: '#f1f5f9', border: '1px dashed #cbd5e1' } : {}}>
                              <div className="fm-card-header">
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : { color: '#8b5cf6' }}>{r.maphieuluong || r.id}</span>
                                 {r.trangthai === 'Đã chi' ? (
                                    <span className="fm-status-badge status-success">
                                       <CheckCircle2 size={12} /> Đã chi
                                    </span>
                                 ) : (
                                    <span className="fm-status-badge status-pending">
                                       <Clock size={12} /> Chờ duyệt
                                    </span>
                                 )}
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Nhân viên:</span> <strong className="text-primary">{r.tennv} ({r.manv})</strong></div>
                                 <div className="fm-card-row"><span>Kỳ lương:</span> <strong>Tháng {r.thang}</strong></div>
                                 <div className="fm-card-row price-row">
                                    <span>Thực nhận:</span>
                                    <strong style={{ color: '#2563eb', fontSize: '1.1rem' }}>{fCur(r.thucnhan)} ₫</strong>
                                 </div>
                                 <div className="fm-card-actions" style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem' }}>
                                    {!deleted ? (
                                       <>
                                          <button className="fm-action-btn btn-view" onClick={() => setViewSalarySlipModal({ isOpen: true, item: r })}><Printer size={14} /> Xem & In</button>
                                          <button className="fm-action-btn btn-edit" onClick={() => openEditSalaryModal(r)}><Edit2 size={14} /> Sửa</button>
                                          {r.trangthai !== 'Đã chi' && (
                                             <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => setApproveSalaryModal({ isOpen: true, item: r, wallet: r.hinhthuc || (walletsConfig[0]?.name || 'Tiền mặt') })}><CheckCircle2 size={14} /> Duyệt</button>
                                          )}
                                          <button className="btn-danger-sm" onClick={() => handleDelete(r.maphieuluong ? 'maphieuluong' : 'id', r.maphieuluong || r.id, 'tbl_luong')}><Trash2 size={16} /> Xóa</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>ĐÃ XÓA</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               </>
            );
         default:
            return <div className="p-5 text-center text-muted">Vui lòng chọn một phân hệ Quản lý Tài chính/Kho/Dịch vụ.</div>
      }
   };

   let extractedNguoiNhan = printReceipt?.nguoinhan || '';
   let extractedMota = printReceipt?.mota || printReceipt?.hangmucchi || '';

   if (printReceipt?.mota && printReceipt.mota.includes('[Người giao dịch: ')) {
      const match = printReceipt.mota.match(/\[Người giao dịch:\s*(.*?)\]\s*(.*)/);
      if (match) {
         extractedNguoiNhan = extractedNguoiNhan || match[1];
         extractedMota = match[2] || printReceipt.hangmucchi || '';
      }
   }

   return (
      <div className="finance-manager animate-fade-in">

         {/* STATS MATRIX */}
         <div className="fm-stats-layout">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.4rem' }}>
               <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  {activeSubTab === 'doanhthudukien' ? (
                     <span className="fm-date-range-display" style={{ fontSize: '0.88rem', color: '#0f766e', fontWeight: 600, background: '#f0fdfa', padding: '0.4rem 0.85rem', borderRadius: '8px', border: '1px solid #14b8a6', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={16} /> Dòng tiền tương lai (Toàn bộ thời gian - Không lọc theo ngày)
                     </span>
                  ) : (
                     <>
                        <div className="fm-date-filter">
                           <select value={dateFilter} onChange={e => {
                              setDateFilter(e.target.value);
                              if (e.target.value === 'custom') {
                                 setCustomDateRange({
                                    start: new Date().toISOString().split('T')[0],
                                    end: new Date().toISOString().split('T')[0]
                                 });
                              }
                           }}>
                              <option value="today">Hôm nay</option>
                              <option value="yesterday">Hôm qua</option>
                              <option value="7days">7 ngày qua</option>
                              <option value="this_month">Trong tháng này</option>
                              <option value="last_month">Tháng trước</option>
                              <option value="custom">Tùy chọn ngày...</option>
                              <option value="all">Toàn bộ thời gian</option>
                           </select>
                        </div>
                        {activeDateRangeStr && (
                           <span className="fm-date-range-display" style={{ fontSize: '0.9rem', color: '#10b981', fontWeight: 600, background: '#ecfdf5', padding: '0.35rem 0.8rem', borderRadius: '6px', border: '1px solid #10b981' }}>
                              {activeDateRangeStr}
                           </span>
                        )}
                     </>
                  )}
                  {activeSubTab === 'phieuchi' && (
                     <div className="fm-loaiphieu-filter">
                        <select value={loaiPhieuFilter} onChange={e => setLoaiPhieuFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                           <option value="">Tất cả loại phiếu</option>
                           <option value="Chi">Phiếu chi</option>
                           <option value="Thu">Thu khác</option>
                        </select>
                     </div>
                  )}
                  <div className="fm-hinhthuc-filter">
                     <select value={hinhThucFilter} onChange={e => setHinhThucFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                        <option value="">Tất cả hình thức</option>
                        {walletsConfig.length > 0 ? walletsConfig.map(w => (
                           <option key={w.id} value={w.name}>{w.name}</option>
                        )) : <option value="Tiền mặt">Tiền mặt</option>}
                     </select>
                  </div>
               </div>
               {dateFilter === 'custom' && activeSubTab !== 'doanhthudukien' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', width: 'fit-content' }}>
                     <label style={{ fontSize: '0.9rem', fontWeight: 600, color: '#475569' }}>Từ:</label>
                     <input type="date" value={customDateRange.start} onChange={e => setCustomDateRange({ ...customDateRange, start: e.target.value })} style={{ padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                     <label style={{ fontSize: '0.9rem', fontWeight: 600, color: '#475569' }}>Đến:</label>
                     <input type="date" value={customDateRange.end} onChange={e => setCustomDateRange({ ...customDateRange, end: e.target.value })} style={{ padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                     <button onClick={fetchData} className="btn-blue" style={{ padding: '0.4rem 1.2rem', borderRadius: '6px', fontWeight: 600, border: 'none', background: '#3b82f6', color: 'white', cursor: 'pointer', boxShadow: '0 2px 4px rgba(59,130,246,0.3)' }}>Lọc Dữ Liệu</button>
                  </div>
               )}
            </div>

            {config?.hienvithuchi && (
               <div className="fm-stats-toprow">
                  <div className="fm-dau-ky-info">
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        <span className="text-muted" style={{ fontSize: '0.85rem', fontWeight: 600, color: '#64748b' }}>
                           Ngày mốc: <strong style={{ color: '#0f172a', fontWeight: 800 }}>{initialBalances.ngaylap ? formatDateRaw(initialBalances.ngaylap) : 'Chưa thiết lập'}</strong>
                        </span>
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'nowrap' }}>
                           {!initialBalances.id && (
                              <button className="fm-btn-add-dauky" onClick={() => {
                                 setBalanceData({ vi1: initialBalances.vi1, vi2: initialBalances.vi2, vi3: initialBalances.vi3, vi4: initialBalances.vi4 });
                                 setBalanceModal(true);
                              }}><Plus size={14} /> Đầu Kỳ</button>
                           )}
                           <button className="fm-btn-add-dauky" style={{ background: '#8b5cf6', whiteSpace: 'nowrap', padding: '0.35rem 0.65rem', fontSize: '0.8rem' }} onClick={handleOpenCanDoi}>
                              <Activity size={14} /> Cân Đối Dòng Tiền
                           </button>
                           <button className="fm-btn-add-dauky" style={{ background: '#ffffff', color: '#475569', border: '1px solid #cbd5e1', whiteSpace: 'nowrap', padding: '0.35rem 0.65rem', fontSize: '0.8rem' }} onClick={handleOpenHistory} title="Xem lịch sử biến động quỹ đầu kỳ">
                              <Clock size={14} color="#64748b" /> Lịch sử
                           </button>
                        </div>
                     </div>
                  </div>

                  <div className="fm-top-right">
                     {walletsConfig.map(w => (
                        <div className="fm-wallet-card" key={w.id}>
                           <div className="fm-wc-row" style={{ marginBottom: '0.3rem' }}>
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>{w.name}:</span>
                              <strong style={{ color: '#0284c7', fontSize: '1rem', fontWeight: 800 }}>{fCur(initialBalances[w.id])}</strong>
                           </div>
                           <div className="fm-wc-row">
                              <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>HIỆN TẠI:</span>
                              <strong style={{ fontSize: '1.05rem', color: '#0f172a', fontWeight: 800 }}>{fCur(currentBalances[w.id])}</strong>
                           </div>
                        </div>
                     ))}
                  </div>
               </div>
            )}

            <div className="fm-stats-grid">
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('hoadon'); setLoaiPhieuFilter(''); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-hocphi"><GraduationCap size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Thu học phí</span>
                     <span className="fm-stat-value text-success">{fCur(stats.thuHocPhi)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('doanhthudukien'); setLoaiPhieuFilter(''); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-dukien"><Clock size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Doanh thu dự kiến</span>
                     <span className="fm-stat-value" style={{ color: '#0f766e' }}>{fCur(stats.doanhThuDuKien)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('phieuchi'); setLoaiPhieuFilter('Chi'); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-chi"><TrendingDown size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Phiếu chi</span>
                     <span className="fm-stat-value text-danger">{fCur(stats.phieuChi)}</span>
                  </div>
               </div>
               <div className="fm-stat-card card-chiluong" onClick={() => { if (setActiveSubTab) setActiveSubTab('phieuluong'); setLoaiPhieuFilter(''); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-luong"><Banknote size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Chi lương</span>
                     <span className="fm-stat-value" style={{ color: '#a855f7' }}>{fCur(stats.chiLuong)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('nhapkho'); setLoaiPhieuFilter(''); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-nhap"><Package size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Nhập kho</span>
                     <span className="fm-stat-value" style={{ color: '#ec4899' }}>{fCur(stats.nhapKho)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('billhang'); setLoaiPhieuFilter(''); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-banhang"><ShoppingCart size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Thu bán hàng</span>
                     <span className="fm-stat-value" style={{ color: '#14b8a6' }}>{fCur(stats.thuBanHang)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => { if (setActiveSubTab) setActiveSubTab('phieuchi'); setLoaiPhieuFilter('Thu'); }} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-thukhac"><Activity size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Thu khác</span>
                     <span className="fm-stat-value text-primary">{fCur(stats.thuKhac)}</span>
                  </div>
               </div>
            </div>
         </div>

         <div className="fm-toolbar">
            <div className="fm-tb-left">
               <div className="fm-search">
                  <Search size={16} className="text-muted" />
                  <input
                     type="text"
                     value={searchTerm}
                     onChange={e => setSearchTerm(e.target.value)}
                     placeholder="Tìm kiếm..."
                     autoComplete="off"
                     name="fm-search-input"
                  />
               </div>
            </div>
            <div className="fm-tb-right" style={{ display: 'flex', gap: '0.5rem' }}>
               {activeSubTab === 'phieuchi' ? (
                  <>
                     <button className="fm-btn-add-dauky" style={{ background: '#10b981' }} onClick={() => {
                        setPhieuData({ hangmucchi: '', nguoinhan: '', mota: '', chiphi: '', manv: currentUser?.manv || '', hinhthuc: walletsConfig[0]?.name || 'Tiền mặt' });
                        setAddPhieuModal({ isOpen: true, type: 'Thu' });
                     }}><Plus size={16} /> Thêm Phiếu Thu</button>
                     <button className="fm-btn-add-dauky" style={{ background: '#ef4444' }} onClick={() => {
                        setPhieuData({ hangmucchi: '', nguoinhan: '', mota: '', chiphi: '', manv: currentUser?.manv || '', hinhthuc: walletsConfig[0]?.name || 'Tiền mặt' });
                        setAddPhieuModal({ isOpen: true, type: 'Chi' });
                     }}><Plus size={16} /> Thêm Phiếu Chi</button>
                     <button className="fm-btn-export" onClick={handleExportExcel} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', border: '1px solid #cbd5e1', padding: '0.5rem 1rem', borderRadius: '6px', background: 'white', fontWeight: 600, cursor: 'pointer' }}><DownloadCloud size={16} /> Xuất ra Excel</button>
                  </>
               ) : activeSubTab === 'nhapkho' ? (
                  <>
                     <button className="fm-btn-add-dauky" style={{ background: '#3b82f6' }} onClick={handleOpenBatchImport}>
                        <Plus size={16} /> Nhập Hàng Loạt
                     </button>
                     <button className="fm-btn-export" onClick={handleExportExcel} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', border: '1px solid #cbd5e1', padding: '0.5rem 1rem', borderRadius: '6px', background: 'white', fontWeight: 600, cursor: 'pointer' }}>
                        <DownloadCloud size={16} /> Xuất ra excel
                     </button>
                  </>
               ) : activeSubTab === 'hoadon' ? (
                  <>
                     <button className="fm-btn-export" onClick={handleExportExcel} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', border: '1px solid #cbd5e1', padding: '0.5rem 1rem', borderRadius: '6px', background: 'white', fontWeight: 600, cursor: 'pointer' }}>
                        <DownloadCloud size={16} /> Xuất ra excel
                     </button>
                     <button
                        className="fm-btn-export"
                        onClick={handleExportMatBaoInvoices}
                        disabled={exportingMatBaoExcel}
                        title={`Lấy toàn bộ thông tin hóa đơn đỏ từ Mắt Bão theo khoảng ngày đang lọc (${activeDateRangeStr || 'toàn bộ thời gian'})`}
                        style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', border: '1px solid #dc2626', padding: '0.5rem 1rem', borderRadius: '6px', background: '#dc2626', color: 'white', fontWeight: 600, cursor: exportingMatBaoExcel ? 'wait' : 'pointer', opacity: exportingMatBaoExcel ? 0.7 : 1 }}
                     >
                        <FileCheck2 size={16} /> {exportingMatBaoExcel ? 'Đang lấy dữ liệu...' : 'Xuất Excel HĐ đỏ'}
                     </button>
                  </>
               ) : (
                  <button className="fm-btn-export" onClick={handleExportExcel} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', border: '1px solid #cbd5e1', padding: '0.5rem 1rem', borderRadius: '6px', background: 'white', fontWeight: 600, cursor: 'pointer' }}>
                     <DownloadCloud size={16} /> Xuất ra excel
                  </button>
               )}
            </div>
         </div>

         <div className="fm-content-block">
            {renderContent()}
         </div>


         {balanceModal && document.body && createPortal(
            <div className="fm-modal-overlay">
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '400px' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#1e293b' }}>Nhập Tiền Đầu Kỳ</h3>
                     <button onClick={() => setBalanceModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
                  </div>
                  <form onSubmit={handleSaveBalances} style={{ padding: '1.5rem' }}>
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        {walletsConfig.map(w => (
                           <div key={w.id}>
                              <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.9rem', fontWeight: 600, color: '#475569' }}>{w.name} (VNĐ)</label>
                              <input type="text" value={fCur(balanceData[w.id])} onChange={e => setBalanceData({ ...balanceData, [w.id]: e.target.value.replace(/,/g, '') })} style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '1rem', fontVariantNumeric: 'tabular-nums' }} />
                           </div>
                        ))}
                        <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0.5rem 0' }}>* Ghi đè mốc đầu kỳ tính từ thời điểm xác nhận hiện tại.</p>
                        <button type="submit" style={{ width: '100%', padding: '0.85rem', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', marginTop: '0.5rem' }}>
                           Xác Nhận Lưu Mốc
                        </button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {addPhieuModal.isOpen && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 9999 }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '540px', background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#1e293b', fontWeight: 800 }}>Thêm Phiếu {addPhieuModal.type} Mới</h3>
                     <button onClick={() => setAddPhieuModal({ isOpen: false, type: 'Chi' })} style={{ background: '#f8fafc', border: 'none', cursor: 'pointer', color: '#64748b', padding: '6px', borderRadius: '8px' }}><X size={20} /></button>
                  </div>
                  <form onSubmit={handleSavePhieu} style={{ padding: '1.25rem 1.5rem' }}>
                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Hạng mục</label>
                           <select
                              required
                              value={phieuData.hangmucchi}
                              onChange={e => setPhieuData({ ...phieuData, hangmucchi: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem' }}
                           >
                              <option value="">-- Chọn hạng mục {addPhieuModal.type} --</option>
                              {(() => {
                                 const raw = addPhieuModal.type === 'Thu' ? config?.hangmucthu : config?.hangmucchi;
                                 if (!raw) return [];
                                 if (Array.isArray(raw)) return raw;
                                 if (typeof raw === 'string') return raw.split(',').map(s => s.trim()).filter(Boolean);
                                 return [];
                              })().map((s, idx) => (
                                 <option key={idx} value={s}>{s}</option>
                              ))}
                              <option value="Khác">Khác</option>
                           </select>
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>{addPhieuModal.type === 'Chi' ? 'Người nhận' : 'Người nộp'}</label>
                           <input type="text" required placeholder="Tên khách hàng/NCC" value={phieuData.nguoinhan} onChange={e => setPhieuData({ ...phieuData, nguoinhan: e.target.value })} style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem' }} />
                        </div>
                     </div>

                     <div style={{ marginBottom: '1rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Nội dung chi tiết</label>
                        <textarea rows={2} required placeholder="Nhập ghi chú bổ sung cho phiếu..." value={phieuData.mota} onChange={e => setPhieuData({ ...phieuData, mota: e.target.value })} style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem', resize: 'none' }} />
                     </div>

                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Số tiền (VNĐ)</label>
                           <input type="text" required value={fCur(phieuData.chiphi)} onChange={e => setPhieuData({ ...phieuData, chiphi: e.target.value.replace(/,/g, '') })} style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #3b82f6', fontSize: '1.1rem', fontWeight: 700, color: '#1e293b', fontVariantNumeric: 'tabular-nums', background: '#eff6ff' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Hình thức</label>
                           <select required value={phieuData.hinhthuc} onChange={e => setPhieuData({ ...phieuData, hinhthuc: e.target.value })} style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem' }}>
                              {walletsConfig.length === 0 && <option value="Tiền mặt">Tiền mặt</option>}
                              {walletsConfig.map(w => (
                                 <option key={w.id} value={w.name}>{w.name}</option>
                              ))}
                           </select>
                        </div>
                     </div>

                     <div style={{ marginBottom: '1.5rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Người lập phiếu</label>
                        <select disabled value={phieuData.manv} style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.95rem', background: '#f8fafc', cursor: 'not-allowed' }}>
                           <option value={phieuData.manv}>{nvMap[phieuData.manv] || phieuData.manv || '-- Nhân viên xác nhận --'}</option>
                        </select>
                     </div>

                     <div style={{ display: 'flex', gap: '1rem' }}>
                        <button type="button" onClick={() => setAddPhieuModal({ isOpen: false, type: 'Chi' })} style={{ flex: 1, padding: '0.85rem', background: '#f1f5f9', color: '#475569', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>Hủy bỏ</button>
                        <button type="submit" style={{ flex: 2, padding: '0.85rem', background: addPhieuModal.type === 'Thu' ? '#10b981' : '#ef4444', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
                           Xác Nhận Lưu Phiếu {addPhieuModal.type}
                        </button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {isBatchImportOpen && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 9999 }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '850px', width: '95%' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#1e293b' }}>Nhập Lô Hàng Hoá</h3>
                     <button type="button" onClick={() => setIsBatchImportOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
                  </div>
                  <form onSubmit={handleSaveBatchImport} style={{ padding: '1.5rem', maxHeight: '75vh', overflowY: 'auto' }}>
                     <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 200px' }}>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.9rem', fontWeight: 600 }}>Nhà Cung Cấp</label>
                           <input type="text" value={batchImportData.nhacungcap} onChange={e => setBatchImportData({ ...batchImportData, nhacungcap: e.target.value })} style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} placeholder="VD: NPP Hà Nội" />
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.9rem', fontWeight: 600 }}>Hình Thức Thanh Toán</label>
                           <select value={batchImportData.hinhthuc} onChange={e => setBatchImportData({ ...batchImportData, hinhthuc: e.target.value })} style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                              {walletsConfig.length === 0 && <option value="Tiền mặt">Tiền mặt</option>}
                              {walletsConfig.map(w => (
                                 <option key={w.id} value={w.name}>{w.name}</option>
                              ))}
                           </select>
                        </div>
                        <div style={{ flex: '1 1 200px' }}>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.9rem', fontWeight: 600 }}>Nhân Viên Nhập</label>
                           <select disabled value={batchImportData.manv} style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'not-allowed' }}>
                              <option value={batchImportData.manv}>{nvMap[batchImportData.manv] || batchImportData.manv || '-- Nhân viên --'}</option>
                           </select>
                        </div>
                     </div>

                     <div style={{ marginBottom: '1rem', borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
                        <h4 style={{ margin: '0 0 1rem 0', color: '#334155' }}>Danh sách sản phẩm nhập</h4>
                        {batchImportData.rows.map((row, i) => (
                           <div key={row.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
                              <div style={{ flex: '2 1 250px' }}>
                                 <select required value={row.mahang} onChange={e => {
                                    const prod = productList.find(p => p.mahang === e.target.value);
                                    handleRowChange(row.id, 'mahang', e.target.value);
                                    if (prod) handleRowChange(row.id, 'gianhap', fCur(prod.gianhap || 0));
                                 }} style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid #cbd5e1' }}>
                                    <option value="">-- Chọn hàng hoá... --</option>
                                    {productList.map(p => (
                                       <option key={p.mahang} value={p.mahang}>{p.tenhang} ({p.mahang})</option>
                                    ))}
                                 </select>
                              </div>
                              <div style={{ flex: '1 1 100px' }}>
                                 <input type="number" min="1" required placeholder="SL nhập" value={row.soluongThem} onChange={e => handleRowChange(row.id, 'soluongThem', e.target.value)} style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                              </div>
                              <div style={{ flex: '1.5 1 150px' }}>
                                 <input type="text" required placeholder="Giá nhập/SP" value={row.gianhap} onChange={e => handleRowChange(row.id, 'gianhap', fCur(e.target.value.replace(/\D/g, '')))} style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid #cbd5e1', textAlign: 'right' }} />
                              </div>
                              <div style={{ flex: '1.5 1 150px', display: 'flex', alignItems: 'center', height: '100%' }}>
                                 <input type="text" disabled value={fCur((parseInt(row.soluongThem || 0) * parseInt((row.gianhap || '').toString().replace(/,/g, '') || 0)))} style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600, textAlign: 'right' }} />
                              </div>
                              {batchImportData.rows.length > 1 && (
                                 <button type="button" onClick={() => handleRemoveRow(row.id)} style={{ padding: '0.65rem', background: '#fee2e2', color: '#ef4444', border: 'none', borderRadius: '6px', cursor: 'pointer' }}><Trash2 size={18} /></button>
                              )}
                           </div>
                        ))}
                        <button type="button" onClick={handleAddRow} style={{ marginTop: '0.5rem', background: 'none', border: '1px dashed #cbd5e1', color: '#3b82f6', padding: '0.5rem 1rem', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                           <Plus size={16} /> Thêm dòng sản phẩm
                        </button>
                     </div>

                     <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', borderTop: '1px solid #e2e8f0', paddingTop: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                        <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                           Tổng giá trị nhập lô: <span style={{ color: '#ef4444', marginLeft: '0.5rem' }}>{fCur(batchImportData.rows.reduce((sum, r) => sum + (parseInt(r.soluongThem || 0) * parseInt((r.gianhap || '').toString().replace(/,/g, '') || 0)), 0))} VNĐ</span>
                        </div>
                        <button type="submit" style={{ padding: '0.85rem 2rem', background: '#10b981', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', fontSize: '1rem' }}>
                           Xác Nhận Nhập Kho Lô Hàng
                        </button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {/* PRINT TEMPLATE - PHIẾU THU CHI */}
         {printReceipt && document.body && createPortal(
            <div className="print-a5-receipt" style={{ position: 'relative', overflow: 'hidden' }}>
               <div style={{ position: 'relative', zIndex: 1 }}>
                  <div className="p-header" style={{ marginBottom: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     {/* LEFT: Logo */}
                     <div style={{ width: '180px', textAlign: 'left' }}>
                        <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '160px', maxHeight: '100px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                     </div>

                     {/* CENTER: Info */}
                     <div style={{ flex: 1, textAlign: 'center' }}>
                        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 900, textTransform: 'uppercase' }}>
                           {config?.tencongty || 'Tên Công Ty'}
                        </h3>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Địa chỉ: {config?.diachicongty}</p>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Số điện thoại: {config?.sdtcongty}</p>
                     </div>

                     {/* RIGHT: Info */}
                     <div style={{ width: '150px', textAlign: 'right', fontSize: '14px' }}>
                        <div>Mã phiếu: <b style={{ fontWeight: 950 }}>{printReceipt.maphieuchi}</b></div>
                        <div>Ngày lập: <span style={{ fontWeight: 600 }}>{new Date(printReceipt.ngaylap).toLocaleDateString("vi-VN")}</span></div>
                     </div>
                  </div>

                  {/* TITLE */}
                  <div style={{ textAlign: "center", fontWeight: "950", fontSize: "24pt", margin: "20px 0", color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>
                     {printReceipt.loaiphieu === 'Thu' ? 'PHIẾU THU' : 'PHIẾU CHI'}
                  </div>

                  <div className="p-content">
                     <div className="p-row">
                        <span className="p-label">Họ tên {printReceipt.loaiphieu === 'Thu' ? 'người nộp tiền' : 'người nhận tiền'}:</span>
                        <span className="p-value font-medium">{extractedNguoiNhan}</span>
                     </div>
                     <div className="p-row">
                        <span className="p-label">Lý do {printReceipt.loaiphieu === 'Thu' ? 'thu' : 'chi'}:</span>
                        <span className="p-value">{extractedMota}</span>
                     </div>
                     <div className="p-row">
                        <span className="p-label">Số tiền:</span>
                        <span className="p-value"><strong style={{ fontSize: '1.1rem' }}>{fCur(printReceipt.chiphi)} VNĐ</strong></span>
                     </div>
                     <div className="p-row">
                        <span className="p-label">Viết bằng chữ:</span>
                        <span className="p-value" style={{ fontStyle: 'italic', fontWeight: 'bold' }}>{READ_NUMBER_VN(pCur(printReceipt.chiphi))}</span>
                     </div>
                  </div>

                  <div className="p-signatures">
                     <div className="sig-date" style={{ gridColumn: '1 / -1', textAlign: 'right', fontStyle: 'italic', marginBottom: '15px', paddingRight: '20px' }}>
                        Ngày {new Date(printReceipt.ngaylap).getDate().toString().padStart(2, '0')} tháng {(new Date(printReceipt.ngaylap).getMonth() + 1).toString().padStart(2, '0')} năm {new Date(printReceipt.ngaylap).getFullYear()}
                     </div>
                     <div className="sig-box">
                        <h4>Giám đốc</h4>
                        <p>(Ký, họ tên)</p>
                     </div>
                     <div className="sig-box">
                        <h4>Kế toán</h4>
                        <p>(Ký, họ tên)</p>
                     </div>
                     <div className="sig-box">
                        <h4>Người lập phiếu</h4>
                        <p>(Ký, họ tên)</p>
                        <div className="sig-name">{nvMap[printReceipt.manv] || printReceipt.manv || ''}</div>
                     </div>
                     <div className="sig-box">
                        <h4>{printReceipt.loaiphieu === 'Thu' ? 'Người nộp tiền' : 'Người nhận tiền'}</h4>
                        <p>(Ký, họ tên)</p>
                        <div className="sig-name">{extractedNguoiNhan}</div>
                     </div>
                  </div>

                  <div className="p-footer-note">
                     <strong>Đã nhận đủ số tiền: </strong>
                     <span style={{ fontStyle: 'italic' }}>{READ_NUMBER_VN(pCur(printReceipt.chiphi))}</span>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* PRINT TEMPLATE - PHIẾU LƯƠNG CHI TIẾT */}
         {printLuong && document.body && createPortal(
            <div className="print-salary-slip-modal" style={{ position: 'absolute', top: 0, left: 0, width: '100%', background: 'white', zIndex: 99999, padding: '10mm' }}>
               <div className="print-salary-slip-paper" style={{ border: '2px solid #000', padding: '0', background: 'white', fontFamily: 'Arial, sans-serif', boxShadow: 'none', borderRadius: '4px', overflow: 'hidden', width: '100%' }}>
                  <div style={{ background: '#b4c6e7', padding: '10px', textAlign: 'center', borderBottom: '2px solid #000' }}>
                     <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#000' }}>PHIẾU LƯƠNG NHÂN VIÊN - {(config?.tencongty || 'TRƯỜNG MẦM NON').toUpperCase()}</h3>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                     <tbody>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', width: '40%' }}>Tháng</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{printLuong.thang}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Mã nhân viên</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', color: '#2563eb' }}>{printLuong.manv}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Họ và tên</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>{printLuong.tennv}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Chức vụ</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{printLuong.chucvu}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Ngày công</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{printLuong.ngaycong || (Array.isArray(printLuong.phucap_khac) ? printLuong.phucap_khac.find(i => i && i._meta)?.ngaycong : '') || '—'}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Ngày nghỉ phép</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{printLuong.ngaynghiphep || (Array.isArray(printLuong.phucap_khac) ? printLuong.phucap_khac.find(i => i && i._meta)?.ngaynghiphep : '') || '—'}</td></tr>

                        <tr style={{ background: '#e9edf4', fontWeight: 900 }}><td colSpan="2" style={{ border: '1px solid #000', padding: '6px 10px' }}>KHOẢN THU</td></tr>
                        {pCur(printLuong.luongcoban) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>LƯƠNG CƠ BẢN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.luongcoban)} ₫</td></tr>}
                        {pCur(printLuong.chuyencan) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>CHUYÊN CẦN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.chuyencan)} ₫</td></tr>}
                        {pCur(printLuong.phucap_bhxh) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP BHXH/BHYT/BHTN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_bhxh)} ₫</td></tr>}
                        {pCur(printLuong.phucap_trachnhiem) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP TRÁCH NHIỆM</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_trachnhiem)} ₫</td></tr>}
                        {pCur(printLuong.phucap_kidscamp) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP KIDS CAMP</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_kidscamp)} ₫</td></tr>}
                        {pCur(printLuong.phucap_dilai) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP ĐI LẠI</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_dilai)} ₫</td></tr>}
                        {pCur(printLuong.phucap_chuyenmon) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP CHUYÊN MÔN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_chuyenmon)} ₫</td></tr>}
                        {Array.isArray(printLuong.phucap_khac) ? (
                           printLuong.phucap_khac.filter(i => i && !i._meta && pCur(i.sotien) > 0).map((i, idx) => (
                              <tr key={`pl-pc-${idx}`}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{(i.ten || 'PHỤ CẤP KHÁC').toUpperCase()}</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(i.sotien)} ₫</td></tr>
                           ))
                        ) : (
                           pCur(printLuong.phucap_khac) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP KHÁC</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.phucap_khac)} ₫</td></tr>
                        )}
                        {pCur(printLuong.thuongle) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>THƯỞNG LỄ/TẾT</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.thuongle)} ₫</td></tr>}
                        {pCur(printLuong.tangluong) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TĂNG LƯƠNG</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.tangluong)} ₫</td></tr>}
                        <tr style={{ background: '#f8fafc', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TỔNG THU NHẬP</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#10b981' }}>{fCur(printLuong.tongthunhap)} ₫</td></tr>

                        {pCur(printLuong.tongkhautru) > 0 && (
                           <>
                              <tr style={{ background: '#e9edf4', fontWeight: 900 }}><td colSpan="2" style={{ border: '1px solid #000', padding: '6px 10px' }}>KHOẢN KHẤU TRỪ</td></tr>
                              {pCur(printLuong.khautru_bhxh) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>KHẤU TRỪ BHXH/BHYT/BHTN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.khautru_bhxh)} ₫</td></tr>}
                              {pCur(printLuong.tamung) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>Tạm ứng</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.tamung)} ₫</td></tr>}
                              {pCur(printLuong.khautru_khac) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>Khấu trừ khác</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(printLuong.khautru_khac)} ₫</td></tr>}
                              {Array.isArray(printLuong.khautru_khac2) && (
                                 printLuong.khautru_khac2.filter(i => i && pCur(i.sotien) > 0).map((i, idx) => (
                                    <tr key={`pl-kt-${idx}`}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{(i.ten || 'KHẤU TRỪ KHÁC').toUpperCase()}</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(i.sotien)} ₫</td></tr>
                                 ))
                              )}
                              <tr style={{ background: '#f8fafc', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TỔNG KHẤU TRỪ</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#ef4444' }}>{fCur(printLuong.tongkhautru)} ₫</td></tr>
                           </>
                        )}

                        <tr style={{ background: '#fef3c7', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px', fontSize: '1rem' }}>THỰC NHẬN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#2563eb', fontSize: '1.05rem' }}>{fCur(printLuong.thucnhan)} ₫</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Bằng chữ</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontStyle: 'italic' }}>{printLuong.bangchu || (READ_NUMBER_VN(pCur(printLuong.thucnhan)) + ' đồng')}</td></tr>
                        <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', verticalAlign: 'top' }}>Ghi chú</td><td style={{ border: '1px solid #000', padding: '6px 10px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{printLuong.ghichu && printLuong.ghichu.trim() ? printLuong.ghichu : 'Không có'}</td></tr>
                        {(() => {
                           const stk = nvStkMap[printLuong.manv];
                           const qrUrl = generateEmployeeBankQRUrl(stk, printLuong.tennv, {
                              amount: pCur(printLuong.thucnhan),
                              infoText: `Thanh toán lương tháng ${printLuong.thang || ''}`
                           });
                           if (!qrUrl) return null;
                           const bank = parseEmployeeBankAccount(stk);
                           return (
                              <tr>
                                 <td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', verticalAlign: 'top' }}>QR nhận lương</td>
                                 <td style={{ border: '1px solid #000', padding: '6px 10px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                       <img src={qrUrl} alt="Mã QR tài khoản nhân viên" style={{ width: '170px', height: '170px', border: '1px solid #000', borderRadius: '6px', objectFit: 'contain', background: '#fff' }} />
                                       <div style={{ fontSize: '0.85rem', lineHeight: 1.5 }}>
                                          <div style={{ fontWeight: 700 }}>QUÉT MÃ QR ĐỂ CHUYỂN KHOẢN LƯƠNG</div>
                                          <div>STK: <b>{bank?.accNo}</b></div>
                                          <div>Ngân hàng (BIN): <b>{bank?.bankId}</b></div>
                                       </div>
                                    </div>
                                 </td>
                              </tr>
                           );
                        })()}
                     </tbody>
                  </table>
               </div>
            </div>,
            document.body
         )}

         {/* PRINT TEMPLATE - PHIẾU THU HỌC PHÍ */}
         {printHoaDon && document.body && createPortal(
            <div className="print-a5-receipt" style={{ position: 'relative', overflow: 'hidden', padding: '20px', background: 'white', color: '#000', width: '800px', fontFamily: 'Arial, sans-serif' }}>
               <div style={{ position: 'relative', zIndex: 1 }}>
                  <div style={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     {/* LEFT: Logo */}
                     <div style={{ width: '180px', textAlign: 'left' }}>
                        <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '120px', maxHeight: '100px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                     </div>

                     {/* CENTER: Info */}
                     <div style={{ flex: 1, textAlign: 'center' }}>
                        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 900, textTransform: 'uppercase' }}>
                           {config?.tencongty || 'Tên Công Ty'}
                        </h2>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Địa chỉ: {config?.diachicongty}</p>
                     </div>

                     {/* RIGHT: Invoice info */}
                     <div style={{ width: '150px', textAlign: 'right', fontSize: '14px' }}>
                        <div>Mã HĐ: <b style={{ fontWeight: 950 }}>{printHoaDon.mahd}</b></div>
                        <div>Ngày lập: <span style={{ fontWeight: 600 }}>{new Date(printHoaDon.ngaylap).toLocaleDateString("vi-VN")}</span></div>
                     </div>
                  </div>

                  <div style={{ textAlign: "center", fontWeight: "950", fontSize: "18pt", margin: "10px 0", color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>
                     BIÊN LAI THU HỌC PHÍ
                  </div>

                  <div style={{ fontSize: "12pt", lineHeight: "1.5", margin: '10px 0' }}>
                     <div style={{ display: "flex", justifyContent: "space-between", marginBottom: '5px' }}>
                        <div>Họ và tên: <b>{hvMap[printHoaDon.mahv]?.tenhv || printHoaDon.tenhv || '_'}</b></div>
                        <div>SĐT: <b>{hvMap[printHoaDon.mahv]?.sdt || printHoaDon.sdt || ""}</b></div>
                     </div>
                     <div>Lớp: <b>{printHoaDon.tenlop}</b></div>
                     <div>
                        Thời lượng đóng: <b>{printHoaDon.thoiluong || "..."}</b>
                     </div>
                     <div style={{ marginTop: '5px' }}>
                        Hình thức đóng tiền: <b>{printHoaDon.hinhthuc || "..."}</b>
                     </div>
                     <hr style={{ border: 'none', borderTop: '1px solid #eee', margin: '10px 0' }} />

                     {(() => {
                        const hocV = pCur(printHoaDon.hocphi);
                        const giamV = pCur(printHoaDon.giamhocphi);
                        const tongV = pCur(printHoaDon.tongcong);
                        let ptS = 0;
                        try {
                           const pts = typeof printHoaDon.phuthu === 'string' ? JSON.parse(printHoaDon.phuthu) : printHoaDon.phuthu;
                           if (Array.isArray(pts)) ptS = pts.reduce((s, it) => s + (it.amount || 0), 0);
                        } catch (e) { }
                        let taS = 0;
                        try {
                           const ta = typeof printHoaDon.tienan === 'string' ? JSON.parse(printHoaDon.tienan) : printHoaDon.tienan;
                           if (ta && ta.amount) taS = ta.amount;
                        } catch (e) { }
                        const rM = pCur(printHoaDon.trutienan);
                        const rT = pCur(printHoaDon.tiennghiphep);
                        const rN = pCur(printHoaDon.trutiendangoai);
                        const calcNocu = tongV - hocV - taS - ptS + giamV + rM + rT + rN;
                        return (
                           <div style={{ display: "flex", justifyContent: "space-between" }}>
                              <div>Học phí: <b>{fCur(printHoaDon.hocphi)} đ</b></div>
                              <div>Giảm HP: <b>{fCur(printHoaDon.giamhocphi)} đ</b></div>
                              <div>Nợ cũ: <b>{fCur(calcNocu)} đ</b></div>
                           </div>
                        );
                     })()}

                     {printHoaDon.tienan && (() => {
                        try {
                           const ta = typeof printHoaDon.tienan === 'string' ? JSON.parse(printHoaDon.tienan) : printHoaDon.tienan;
                           if (ta && ta.amount > 0) {
                              return (
                                 <div style={{ marginTop: '5px', fontSize: '11pt', color: '#3b82f6', fontWeight: 800 }}>
                                    + Tiền ăn ({ta.days} ngày): {fCur(ta.amount)} đ
                                 </div>
                              );
                           }
                        } catch (e) { }
                        return null;
                     })()}

                     {(pCur(printHoaDon.trutienan) > 0 || pCur(printHoaDon.tiennghiphep) > 0 || pCur(printHoaDon.trutiendangoai) > 0) && (
                        <div style={{ display: "flex", justifyContent: "space-between", marginTop: '2px', background: '#fefce8', padding: '2px 5px', borderRadius: '4px' }}>
                           {pCur(printHoaDon.trutienan) > 0 && <div>Trừ tiền ăn: <b>{fCur(printHoaDon.trutienan)} đ</b></div>}
                           {pCur(printHoaDon.tiennghiphep) > 0 && <div>Trừ HP nghỉ: <b>{fCur(printHoaDon.tiennghiphep)} đ</b></div>}
                           {pCur(printHoaDon.trutiendangoai) > 0 && <div>Trừ tiền dã ngoại: <b>{fCur(printHoaDon.trutiendangoai)} đ</b></div>}
                        </div>
                     )}

                     {printHoaDon.phuthu && (() => {
                        try {
                           const pts = typeof printHoaDon.phuthu === 'string' ? JSON.parse(printHoaDon.phuthu) : printHoaDon.phuthu;
                           if (Array.isArray(pts) && pts.length > 0) {
                              return (
                                 <div style={{ marginTop: '5px', padding: '5px', background: '#f9fafb', borderRadius: '4px' }}>
                                    {pts.map((pt, i) => (
                                       <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12pt' }}>
                                          <span>+ {pt.name || 'Phụ thu'}:</span>
                                          <b>{fCur(pt.amount)} đ</b>
                                       </div>
                                    ))}
                                 </div>
                              );
                           }
                        } catch (e) { }
                        return null;
                     })()}

                     <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", marginTop: '5px' }}>
                        <div>Tổng cộng: <b>{fCur(printHoaDon.tongcong)} đ</b></div>
                        <div>Đã đóng: <b style={{ color: '#059669' }}>{fCur(printHoaDon.dadong)} đ</b></div>
                        <div>Còn lại: <b style={{ color: '#dc2626' }}>{fCur(printHoaDon.conno)} đ</b></div>
                     </div>

                     <div style={{ marginTop: '10px' }}>
                        Ghi chú: {printHoaDon.ghichu || ""}
                     </div>
                  </div>

                  {/* FOOTER */}
                  <div style={{ marginTop: 20, fontSize: "11pt", display: "flex", justifyContent: "space-between" }}>
                     <div>
                        Facebook: {config?.tencongty} <br />
                        SĐT/Zalo: {config?.sdtcongty}
                     </div>
                     <div style={{ textAlign: "center" }}>
                        Nhân viên thu tiền <br /><br /><br />
                        <b>{printHoaDon.nhanvien}</b>
                     </div>
                  </div>

                  <div style={{ marginTop: "30px", textAlign: "center", fontStyle: "italic", borderTop: '1px dashed #ccc', paddingTop: '10px', fontSize: '10pt' }}>
                     Lưu ý: Hóa đơn này có giá trị xác nhận việc đóng phí. Vui lòng giữ lại để đối chiếu khi cần thiết.
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* PRINT TEMPLATE - PHIẾU BILL HÀNG POS */}
         {printBill && document.body && createPortal(
            <div className="print-a5-receipt" style={{ position: 'relative', overflow: 'hidden' }}>
               <div style={{ position: 'relative', zIndex: 1 }}>
                  {/* HEADER */}
                  <div className="p-header" style={{ marginBottom: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     {/* LEFT: Logo */}
                     <div style={{ width: '180px', textAlign: 'left' }}>
                        <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '160px', maxHeight: '100px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                     </div>

                     {/* CENTER: Info */}
                     <div style={{ flex: 1, textAlign: 'center' }}>
                        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 900, textTransform: 'uppercase' }}>
                           {config?.tencongty || 'Tên Công Ty'}
                        </h3>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Địa chỉ: {config?.diachicongty}</p>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Số điện thoại: {config?.sdtcongty}</p>
                     </div>

                     {/* RIGHT: Info */}
                     <div style={{ width: '150px', textAlign: 'right', fontSize: '14px' }}>
                        <div>Mã Bill: <b style={{ fontWeight: 950 }}>{printBill.mabill}</b></div>
                        <div>Ngày lập: <span style={{ fontWeight: 600 }}>{new Date(printBill.ngaylap).toLocaleDateString("vi-VN")}</span></div>
                     </div>
                  </div>

                  {/* TITLE */}
                  <div style={{ textAlign: "center", fontWeight: "950", fontSize: "24pt", margin: "20px 0", color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>
                     BIÊN LAI BÁN HÀNG
                  </div>

                  {/* INFO */}
                  <div style={{ fontSize: "13pt", lineHeight: "1.8" }}>

                     <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <div>Họ và tên: <b>{printBill.tenhv}</b></div>
                        <div>SĐT: <b>{printBill.sdt || ""}</b></div>
                     </div>

                     <div className="p-content" style={{ padding: '0' }}>
                        {(() => {
                           const dt = parseNoidung(printBill.hanghoa);
                           return (
                              <table className="p-luong-table">
                                 <thead>
                                    <tr>
                                       {dt.headers.map((h, i) => {
                                          const lower = (h || '').toLowerCase();
                                          const isMoney = lower.includes('lương') || lower.includes('tiền') || lower.includes('đơn giá') || lower.includes('tổng');
                                          const isCenter = lower.includes('số');
                                          return <th key={i} className={isMoney ? 'text-right' : isCenter ? 'text-center' : ''}>{h}</th>
                                       })}
                                    </tr>
                                 </thead>
                                 <tbody>
                                    {dt.rows.map((row, rIdx) => (
                                       <tr key={rIdx}>
                                          {row.map((cell, cIdx) => {
                                             const h = dt.headers[cIdx];
                                             const lower = (h || '').toLowerCase();
                                             const isMoney = lower.includes('đơn giá') || lower.includes('thành tiền');
                                             const isCenter = lower.includes('số') || lower.includes('dvt');
                                             return (
                                                <td key={cIdx} className={isMoney ? 'text-right' : isCenter ? 'text-center' : ''}>
                                                   {isMoney && cell ? fCur(cell) : cell}
                                                </td>
                                             );
                                          })}
                                       </tr>
                                    ))}
                                 </tbody>
                              </table>
                           );
                        })()
                        }
                     </div>
                     <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                        <div>CK giảm: {fCur(printBill.chietkhau)}</div>
                        <div>Tổng cộng: {fCur(printBill.tongcong)}</div>
                        <div>Đã đóng: {fCur(printBill.dadong)}</div>
                        <div>Còn lại: {fCur(printBill.conno)}</div>
                     </div>

                     <div>
                        Ghi chú: {printBill.ghichu || ""}
                     </div>
                  </div>

                  {/* FOOTER */}
                  <div style={{ marginTop: 40, fontSize: "12pt", display: "flex", justifyContent: "space-between" }}>

                     <div>
                        {config?.tencongty || 'Tên Công Ty'} <br />
                        SĐT/Zalo: {config?.sdtcongty}
                     </div>

                     <div style={{ textAlign: "center" }}>
                        Nhân viên thu tiền <br /><br /><br />
                        <b>{printBill.nhanvien}</b>
                     </div>

                  </div>
               </div>
            </div>,
            document.body
         )}


         {/* Removed duplicate batch import portal */}
         {canDoiModal && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 1100, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '420px', maxHeight: '90vh', background: 'white', borderRadius: '16px', display: 'flex', flexDirection: 'column', width: '90%', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
                  <div className="fm-modal-header" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                     <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#1e293b' }}>Cân Đối Dòng Tiền</h3>
                     <button onClick={() => setCanDoiModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '5px' }}><X size={20} /></button>
                  </div>
                  <form onSubmit={handleSaveCanDoi} style={{ padding: '1.25rem', overflowY: 'auto', flex: 1 }}>
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#1e293b' }}>Nội dung cân đối</label>
                           <input type="text" required value={canDoiData.noidung} onChange={e => setCanDoiData({ ...canDoiData, noidung: e.target.value })} style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.95rem' }} placeholder="Lý do cân đối số dư..." />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                           {walletsConfig.map(w => (
                              <div key={w.id} style={{ background: 'white', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                                 <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.name}</label>
                                 <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                                    <span>Đầu kỳ:</span> <b>{fCur(initialBalances[w.id])}</b>
                                 </div>
                                 <div style={{ fontSize: '0.75rem', color: '#0ea5e9', display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
                                    <span>Sổ sách:</span> <b>{fCur(currentBalances[w.id])}</b>
                                 </div>
                                 <input type="text" required value={fCur(canDoiData[w.id])} onChange={e => setCanDoiData({ ...canDoiData, [w.id]: e.target.value.replace(/,/g, '') })} style={{ width: '100%', padding: '0.55rem', marginTop: '0.3rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '1.05rem', fontWeight: 700, color: '#8b5cf6', textAlign: 'right' }} placeholder="Đầu kỳ mới..." />
                              </div>
                           ))}
                        </div>

                        <div style={{ padding: '0.85rem', background: '#fffbeb', borderRadius: '8px', border: '1px solid #fef3c7', fontSize: '0.85rem', color: '#92400e' }}>
                           <p style={{ margin: 0, lineHeight: '1.4' }}>Cập nhật số tiền <b>Đầu kỳ mới</b> để hệ thống bắt đầu thống kê lại theo mốc thực tế.</p>
                        </div>

                        <button type="submit" style={{ width: '100%', padding: '0.85rem', background: '#8b5cf6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', fontSize: '1.05rem', boxShadow: '0 4px 10px rgba(139, 92, 246, 0.2)', marginTop: '0.5rem' }}>
                           Xác Nhận Cân Đối
                        </button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {isHistoryModalOpen && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 1200, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '800px', width: '95%', maxHeight: '85vh', background: 'white', borderRadius: '20px', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '12px', color: '#64748b' }}><History size={24} /></div>
                        <div>
                           <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#1e293b', fontWeight: 800 }}>Lịch Sử Cân Đối Quỹ</h3>
                           <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>Theo dõi các đợt cập nhật số dư thực tế</p>
                        </div>
                     </div>
                     <button onClick={() => setIsHistoryModalOpen(false)} style={{ background: '#f1f5f9', border: 'none', cursor: 'pointer', color: '#64748b', padding: '8px', borderRadius: '10px', transition: 'all 0.2s' }}><X size={20} /></button>
                  </div>
                  <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
                     {historyData.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '3rem', color: '#94a3b8' }}>Chưa có bản ghi cân đối nào.</div>
                     ) : (
                        <div className="history-timeline" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                           {historyData.map((h, idx) => (
                              <div key={h.id} style={{ position: 'relative', borderLeft: '2px solid #e2e8f0', paddingLeft: '1.5rem', paddingBottom: '0.5rem' }}>
                                 <div style={{ position: 'absolute', left: '-9px', top: '0', width: '16px', height: '16px', borderRadius: '50%', background: '#fff', border: '3px solid #8b5cf6' }}></div>
                                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#64748b', background: '#f8fafc', padding: '4px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>{formatDate(h.created_at || h.id)}</span>
                                    <span style={{ fontSize: '0.9rem', color: '#1e293b', fontWeight: 600 }}>NV: {nvMap[h.manv] || h.manv}</span>
                                 </div>
                                 <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                                    <div style={{ fontWeight: 800, marginBottom: '0.75rem', color: '#475569', fontSize: '1rem' }}>📝 {h.noidung}</div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
                                       {walletsConfig.map(w => {
                                          const diff = h[w.id] || {};
                                          const truoc = pCur(diff.truoc) || 0;
                                          const sau = pCur(diff.sau) || 0;
                                          return (
                                             <div key={w.id} style={{ background: 'white', padding: '10px 14px', borderRadius: '12px', border: '1px solid #f1f5f9', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                                                <div style={{ fontSize: '0.75rem', fontWeight: 850, color: '#475569', marginBottom: '8px', borderBottom: '1px solid #f1f5f9', paddingBottom: '4px' }}>{w.name}</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem' }}>
                                                   <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                                                      <span>Đầu kỳ cũ:</span>
                                                      <span style={{ fontWeight: 600 }}>{fCur(diff.dauky || 0)}</span>
                                                   </div>
                                                   <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b' }}>
                                                      <span>Sổ sách:</span>
                                                      <span style={{ fontWeight: 600 }}>{fCur(truoc)}</span>
                                                   </div>
                                                   <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 850, color: '#1e293b', borderTop: '1px dashed #e2e8f0', paddingTop: '4px', marginTop: '2px' }}>
                                                      <span>Đầu kỳ mới:</span>
                                                      <span style={{ color: '#8b5cf6' }}>{fCur(sau)}</span>
                                                   </div>
                                                   {(() => {
                                                      const chenhLech = truoc - sau;
                                                      if (chenhLech === 0) return null;
                                                      return (
                                                         <div style={{ fontSize: '0.75rem', fontWeight: 800, color: chenhLech > 0 ? '#ef4444' : '#10b981', textAlign: 'right', marginTop: '2px', background: chenhLech > 0 ? '#fef2f2' : '#f0fdf4', padding: '2px 6px', borderRadius: '4px', alignSelf: 'flex-end' }}>
                                                            {chenhLech > 0 ? '↓ Chênh lệch: -' : '↑ Chênh lệch: +'}{fCur(Math.abs(chenhLech))}
                                                         </div>
                                                      );
                                                   })()}
                                                </div>
                                             </div>
                                          );
                                       })}
                                    </div>
                                 </div>
                              </div>
                           ))}
                        </div>
                     )}
                  </div>
               </div>
            </div>,
            document.body
         )}

         {confirmDialog.isOpen && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 2000 }}>
               <div className="fm-modal-content animate-slide-up" style={{ backgroundColor: 'white', maxWidth: '440px', borderRadius: '32px', padding: '2.5rem', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.5rem' }}>
                     {confirmDialog.actionType === 'DELETE' ? (
                        <div style={{ background: '#fee2e2', padding: '1.5rem', borderRadius: '50%', color: '#ef4444' }}>
                           <Trash2 size={40} />
                        </div>
                     ) : (
                        <div style={{ background: '#dcfce3', padding: '1.5rem', borderRadius: '50%', color: '#22c55e' }}>
                           <CheckCircle2 size={40} />
                        </div>
                     )}
                  </div>
                  <h3 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '1rem', color: '#0f172a' }}>
                     {confirmDialog.title}
                  </h3>
                  <p style={{ color: '#64748b', fontSize: '1.05rem', lineHeight: '1.6', marginBottom: '2rem', padding: '0 10px' }}>
                     {confirmDialog.message}
                  </p>

                  {confirmDialog.actionType && (
                     <div style={{ marginBottom: '2rem', textAlign: 'left' }}>
                        <label style={{ display: 'block', marginBottom: '0.75rem', fontWeight: 700, color: '#334155', fontSize: '1rem' }}>Xác nhận mật khẩu:</label>
                        <input
                           type="password"
                           autoComplete="new-password"
                           autoFocus
                           value={deletePassword}
                           onChange={(e) => setDeletePassword(e.target.value)}
                           onKeyDown={(e) => e.key === 'Enter' && executeConfirmAction()}
                           placeholder="Mật khẩu của bạn..."
                           style={{ width: '100%', height: '52px', padding: '0 1rem', borderRadius: '14px', border: '1px solid #e2e8f0', fontSize: '1rem', transition: 'border-color 0.2s' }}
                        />
                     </div>
                  )}

                  <div style={{ display: 'flex', gap: '1.25rem' }}>
                     <button onClick={() => { setConfirmDialog({ ...confirmDialog, isOpen: false }); setDeletePassword(''); }} style={{ flex: 1, height: '56px', borderRadius: '16px', background: 'white', border: '1px solid #e2e8f0', color: '#475569', fontSize: '1.1rem', fontWeight: 700, cursor: 'pointer' }}>Quay lại</button>
                     <button onClick={() => executeConfirmAction()} style={{ flex: 1, height: '56px', borderRadius: '16px', background: '#22c55e', border: 'none', color: 'white', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 15px -3px rgba(34, 197, 94, 0.4)' }}>Đồng ý</button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {editInvoiceModal.isOpen && editInvoiceModal.data && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 1150 }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '600px', background: '#fff', borderRadius: '20px', width: '95%', maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                     <h3 style={{ margin: 0, fontSize: '1.20rem', fontWeight: 800, color: '#1e293b' }}>Chỉnh Sửa Hóa Đơn {editInvoiceModal.data.mahd}</h3>
                     <button onClick={() => setEditInvoiceModal({ isOpen: false, data: null, password: '' })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
                  </div>
                  <form style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }} onSubmit={handleSaveEditInvoice}>
                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                        <div style={{ gridColumn: '1 / -1' }}>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày lập HĐ</label>
                           <input type="date" value={editInvoiceModal.data.ngaylap ? editInvoiceModal.data.ngaylap.split('T')[0] : ''} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, ngaylap: e.target.value + 'T' + (p.data.ngaylap?.split('T')[1] || '00:00:00') } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Thời lượng / Tháng</label>
                           <input type="text" value={editInvoiceModal.data.thoiluong || ''} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, thoiluong: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} placeholder="VD: Tháng 10/2023" />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Số buổi học</label>
                           <input type="number" value={editInvoiceModal.data.sobuoihoc || ''} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, sobuoihoc: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày bắt đầu</label>
                           <input type="date" value={editInvoiceModal.data.ngaybatdau || ''} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, ngaybatdau: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày kết thúc</label>
                           <input type="date" value={editInvoiceModal.data.ngayketthuc || ''} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, ngayketthuc: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                     </div>

                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem', padding: '1rem', background: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Học phí gốc (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.hocphi)} onChange={e => {
                              const val = pCur(e.target.value);
                              const old = pCur(editInvoiceModal.data.hocphi);
                              const diff = val - old;
                              const newTong = pCur(editInvoiceModal.data.tongcong) + diff;
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, hocphi: val, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Giảm trừ học phí (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.giamhocphi)} onChange={e => {
                              const val = pCur(e.target.value);
                              const old = pCur(editInvoiceModal.data.giamhocphi);
                              const diff = val - old;
                              const newTong = pCur(editInvoiceModal.data.tongcong) - diff;
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, giamhocphi: val, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', color: '#dc2626' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Trừ tiền ăn (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.trutienan)} onChange={e => {
                              const val = pCur(e.target.value);
                              const old = pCur(editInvoiceModal.data.trutienan);
                              const diff = val - old;
                              const newTong = pCur(editInvoiceModal.data.tongcong) - diff;
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, trutienan: val, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Trừ HP nghỉ (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.tiennghiphep)} onChange={e => {
                              const val = pCur(e.target.value);
                              const old = pCur(editInvoiceModal.data.tiennghiphep);
                              const diff = val - old;
                              const newTong = pCur(editInvoiceModal.data.tongcong) - diff;
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, tiennghiphep: val, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Trừ tiền dã ngoại (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.trutiendangoai)} onChange={e => {
                              const val = pCur(e.target.value);
                              const old = pCur(editInvoiceModal.data.trutiendangoai);
                              const diff = val - old;
                              const newTong = pCur(editInvoiceModal.data.tongcong) - diff;
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, trutiendangoai: val, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                        </div>
                     </div>

                     <div style={{ marginBottom: '1rem', padding: '1rem', background: '#eff6ff', borderRadius: '12px', border: '1px solid #bfdbfe' }}>
                        <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#1e40af' }}>Tiền ăn</label>
                        {(() => {
                           let ta = { amount: 0, days: 0 };
                           try {
                              ta = typeof editInvoiceModal.data.tienan === 'string' ? JSON.parse(editInvoiceModal.data.tienan) : (editInvoiceModal.data.tienan || { amount: 0, days: 0 });
                           } catch (e) { }
                           return (
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                 <div>
                                    <label style={{ display: 'block', marginBottom: '0.2rem', fontSize: '0.75rem', color: '#1e40af' }}>Số tiền (đ)</label>
                                    <input type="text" value={fCur(ta.amount)} onChange={e => {
                                       const val = pCur(e.target.value);
                                       const old = pCur(ta.amount);
                                       const diff = val - old;
                                       const newTa = { ...ta, amount: val };
                                       const newTong = pCur(editInvoiceModal.data.tongcong) + diff;
                                       setEditInvoiceModal(p => ({ ...p, data: { ...p.data, tienan: newTa, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                                    }} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid #bfdbfe' }} />
                                 </div>
                                 <div>
                                    <label style={{ display: 'block', marginBottom: '0.2rem', fontSize: '0.75rem', color: '#1e40af' }}>Số ngày</label>
                                    <input type="number" value={ta.days || 0} onChange={e => {
                                       const val = parseInt(e.target.value, 10) || 0;
                                       const newTa = { ...ta, days: val };
                                       setEditInvoiceModal(p => ({ ...p, data: { ...p.data, tienan: newTa } }));
                                    }} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid #bfdbfe' }} />
                                 </div>
                              </div>
                           );
                        })()}
                     </div>

                     <div style={{ marginBottom: '1rem', padding: '1rem', background: '#f5f3ff', borderRadius: '12px', border: '1px solid #ddd6fe' }}>
                        <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#5b21b6' }}>Phụ thu</label>
                        {(() => {
                           let pts = [];
                           try {
                              pts = typeof editInvoiceModal.data.phuthu === 'string' ? JSON.parse(editInvoiceModal.data.phuthu) : (Array.isArray(editInvoiceModal.data.phuthu) ? editInvoiceModal.data.phuthu : []);
                           } catch (e) { }
                           return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                 {pts.map((pt, i) => (
                                    <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                                       <input type="text" value={pt.name} onChange={e => {
                                          const newPts = [...pts];
                                          newPts[i].name = e.target.value;
                                          setEditInvoiceModal(p => ({ ...p, data: { ...p.data, phuthu: newPts } }));
                                       }} style={{ flex: 2, padding: '0.4rem', borderRadius: '6px', border: '1px solid #ddd6fe' }} placeholder="Tên phụ thu" />
                                       <input type="text" value={fCur(pt.amount)} onChange={e => {
                                          const oldPtVal = pts[i].amount || 0;
                                          const newPtVal = pCur(e.target.value);
                                          const diff = newPtVal - oldPtVal;
                                          const newPts = [...pts];
                                          newPts[i].amount = newPtVal;
                                          const newTong = pCur(editInvoiceModal.data.tongcong) + diff;
                                          setEditInvoiceModal(p => ({ ...p, data: { ...p.data, phuthu: newPts, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                                       }} style={{ flex: 1, padding: '0.4rem', borderRadius: '6px', border: '1px solid #ddd6fe' }} placeholder="Số tiền" />
                                       <button type="button" onClick={() => {
                                          const deletedVal = pts[i].amount || 0;
                                          const newPts = pts.filter((_, idx) => idx !== i);
                                          const newTong = pCur(editInvoiceModal.data.tongcong) - deletedVal;
                                          setEditInvoiceModal(p => ({ ...p, data: { ...p.data, phuthu: newPts, tongcong: newTong, conno: newTong - pCur(p.data.dadong) } }));
                                       }} style={{ background: '#fee2e2', border: 'none', color: '#ef4444', borderRadius: '6px', padding: '0.4rem' }}><X size={14} /></button>
                                    </div>
                                 ))}
                                 <button type="button" onClick={() => {
                                    const newPts = [...pts, { name: '', amount: 0 }];
                                    setEditInvoiceModal(p => ({ ...p, data: { ...p.data, phuthu: newPts } }));
                                 }} style={{ background: '#fff', border: '1px dashed #7c3aed', padding: '0.4rem', borderRadius: '6px', fontSize: '0.8rem', color: '#7c3aed', fontWeight: 600 }}>+ Thêm phụ thu</button>
                              </div>
                           );
                        })()}
                     </div>

                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem', marginBottom: '1rem', padding: '1rem', background: '#fff7ed', borderRadius: '12px', border: '1px solid #ffedd5' }}>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 800, color: '#9a3412' }}>Tổng cộng (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.tongcong)} onChange={e => {
                              const val = pCur(e.target.value);
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, tongcong: val, conno: val - pCur(p.data.dadong) } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #9a3412', fontWeight: 900, fontSize: '1.05rem', color: '#9a3412', background: '#fff' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#059669' }}>Đã nộp (đ)</label>
                           <input type="text" value={fCur(editInvoiceModal.data.dadong)} onChange={e => {
                              const val = pCur(e.target.value);
                              setEditInvoiceModal(p => ({ ...p, data: { ...p.data, dadong: val, conno: pCur(p.data.tongcong) - val } }));
                           }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #059669', fontWeight: 700, color: '#059669' }} />
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#dc2626' }}>Còn nợ (đ)</label>
                           <input disabled type="text" value={fCur(editInvoiceModal.data.conno)} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #fecaca', background: '#fff', fontWeight: 700, color: '#dc2626' }} />
                        </div>
                     </div>

                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Hình thức thanh toán</label>
                           <select value={editInvoiceModal.data.hinhthuc} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, hinhthuc: e.target.value } }))} style={{ width: '100%', height: '42px', padding: '0 0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }}>
                              {walletsConfig.length > 0 ? walletsConfig.map(w => <option key={w.id} value={w.name}>{w.name}</option>) : <option value="Tiền mặt">Tiền mặt</option>}
                           </select>
                        </div>
                        <div>
                           <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ghi chú</label>
                           <textarea value={editInvoiceModal.data.ghichu} onChange={e => setEditInvoiceModal(p => ({ ...p, data: { ...p.data, ghichu: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', resize: 'none' }} rows={2} />
                        </div>
                     </div>

                     <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', flexShrink: 0 }}>
                        <button type="button" onClick={() => setEditInvoiceModal({ isOpen: false, data: null, password: '' })} style={{ flex: 1, padding: '0.85rem', borderRadius: '12px', background: '#f1f5f9', border: 'none', fontWeight: 700, cursor: 'pointer', color: '#64748b' }}>Hủy bỏ</button>
                        <button type="submit" style={{ flex: 2, padding: '0.85rem', borderRadius: '12px', background: '#3b82f6', color: 'white', border: 'none', fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 15px -3px rgba(59, 130, 246, 0.4)', fontSize: '1.05rem' }}>Lưu Thay Đổi</button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {editBillModal.isOpen && createPortal(
            <div className="fm-modal-overlay">
               <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '540px', width: '95%', maxHeight: '90vh', borderRadius: '20px', overflow: 'hidden', padding: 0, display: 'flex', flexDirection: 'column' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem 1.5rem', background: '#fff', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                     <h3 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b' }}>Sửa Bill Bán Hàng {editBillModal.data?.mabill}</h3>
                     <button type="button" className="tm-btn-icon" onClick={() => setEditBillModal({ isOpen: false, data: null, password: '' })} style={{ color: '#94a3b8' }}><X size={24} /></button>
                  </div>
                  <form onSubmit={handleSaveEditBill} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                     <div className="fm-modal-body" style={{ padding: '1.5rem', overflowY: 'auto', background: '#fff', flex: 1 }}>
                        {/* Product List Card */}
                        <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem', marginBottom: '1.5rem' }}>
                           <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                              <span style={{ fontWeight: 700, color: '#334155' }}>Danh sách sản phẩm</span>
                              <span style={{ fontSize: '0.85rem', color: '#94a3b8' }}>{editBillModal.data.items.length} mục</span>
                           </div>

                           <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                              {editBillModal.data.items.map((item, idx) => (
                                 <div key={idx} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', position: 'relative' }}>
                                    <button type="button" onClick={() => {
                                       const newItems = editBillModal.data.items.filter((_, i) => i !== idx);
                                       const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                       const finalTotal = subtotal - pCur(editBillModal.data.chietkhau);
                                       setEditBillModal(p => ({ ...p, data: { ...p.data, items: newItems, tongcong: finalTotal, conno: finalTotal - p.data.dadong } }));
                                    }} style={{ position: 'absolute', top: '8px', right: '8px', color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer' }}><X size={16} /></button>

                                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e293b', marginBottom: '10px', paddingRight: '20px' }}>
                                       {item.mahang ? `${item.mahang}|` : ''}{item.tenhang}{item.dvt ? `|${item.dvt}` : ''}
                                    </div>

                                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end' }}>
                                       <div style={{ flex: 1 }}>
                                          <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>SL (-)</label>
                                          <input type="number" value={item.qty} style={{ width: '100%', height: '36px', padding: '0 8px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.9rem' }} onChange={e => {
                                             const val = parseInt(e.target.value, 10) || 0;
                                             const newItems = [...editBillModal.data.items];
                                             newItems[idx].qty = val;
                                             const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                             const finalTotal = subtotal - pCur(editBillModal.data.chietkhau);
                                             setEditBillModal(p => ({ ...p, data: { ...p.data, items: newItems, tongcong: finalTotal, conno: finalTotal - p.data.dadong } }));
                                          }} />
                                       </div>
                                       <div style={{ flex: 1.5 }}>
                                          <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>Đơn giá (đ)</label>
                                          <input type="text" value={fCur(item.giaban)} style={{ width: '100%', height: '36px', padding: '0 8px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.9rem' }} onChange={e => {
                                             const val = pCur(e.target.value);
                                             const newItems = [...editBillModal.data.items];
                                             newItems[idx].giaban = val;
                                             const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                             const finalTotal = subtotal - pCur(editBillModal.data.chietkhau);
                                             setEditBillModal(p => ({ ...p, data: { ...p.data, items: newItems, tongcong: finalTotal, conno: finalTotal - p.data.dadong } }));
                                          }} />
                                       </div>
                                       <div style={{ flex: 1, textAlign: 'right' }}>
                                          <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>Thành tiền</label>
                                          <div style={{ fontSize: '1rem', fontWeight: 800, color: '#0ea5e9' }}>{fCur(item.qty * item.giaban)}</div>
                                       </div>
                                    </div>
                                 </div>
                              ))}
                              <button type="button" onClick={() => {
                                 const newItems = [...editBillModal.data.items, { mahang: '', tenhang: 'Sản phẩm mới', dvt: 'Cái', qty: 1, giaban: 0 }];
                                 setEditBillModal(p => ({ ...p, data: { ...p.data, items: newItems } }));
                              }} style={{ width: '100%', padding: '10px', background: '#fff', border: '1px dashed #e2e8f0', borderRadius: '12px', color: '#3b82f6', fontWeight: 600, cursor: 'pointer' }}>+ Thêm sản phẩm</button>
                           </div>
                        </div>

                        {/* Financial Grid */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', marginBottom: '1.25rem' }}>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Chiết khấu (đ)</label>
                              <input type="text" value={fCur(editBillModal.data.chietkhau)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem', fontWeight: 600 }} onChange={e => {
                                 const val = pCur(e.target.value);
                                 const subtotal = editBillModal.data.items.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                 const finalTotal = subtotal - val;
                                 setEditBillModal(p => ({ ...p, data: { ...p.data, chietkhau: val, tongcong: finalTotal, conno: finalTotal - p.data.dadong } }));
                              }} />
                           </div>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#16a34a', marginBottom: '0.5rem' }}>Tổng cộng (đ)</label>
                              <input type="text" disabled value={fCur(editBillModal.data.tongcong)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '1rem', fontWeight: 700, color: '#1e293b' }} />
                           </div>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#3b82f6', marginBottom: '0.5rem' }}>Đã thanh toán (đ)</label>
                              <input type="text" value={fCur(editBillModal.data.dadong)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', border: '1px solid #3b82f6', fontSize: '1rem', fontWeight: 700, color: '#1e293b' }} onChange={e => {
                                 const val = pCur(e.target.value);
                                 setEditBillModal(p => ({ ...p, data: { ...p.data, dadong: val, conno: p.data.tongcong - val } }));
                              }} />
                           </div>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#ef4444', marginBottom: '0.5rem' }}>Còn nợ (đ)</label>
                              <input type="text" disabled value={fCur(editBillModal.data.conno)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', background: '#fef2f2', border: '1px solid #fecaca', fontSize: '1rem', fontWeight: 700, color: '#ef4444' }} />
                           </div>
                        </div>

                        {/* Form Group for Payment & Notes */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Hình thức thanh toán</label>
                              <select style={{ width: '100%', height: '48px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem', background: '#fff' }} value={editBillModal.data.hinhthuc} onChange={e => setEditBillModal(p => ({ ...p, data: { ...p.data, hinhthuc: e.target.value } }))}>
                                 {walletsConfig.map(w => <option key={w.id} value={w.name}>{w.name}</option>)}
                              </select>
                           </div>
                           <div>
                              <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Ghi chú bill</label>
                              <textarea style={{ width: '100%', minHeight: '80px', padding: '12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '0.95rem', resize: 'none' }} value={editBillModal.data.ghichu} onChange={e => setEditBillModal(p => ({ ...p, data: { ...p.data, ghichu: e.target.value } }))} placeholder="Nhập ghi chú cho bill..." />
                           </div>
                        </div>
                     </div>

                     <div className="fm-modal-footer" style={{ padding: '1.5rem', display: 'flex', gap: '1rem', background: '#fff', borderTop: '1px solid #f1f5f9', flexShrink: 0 }}>
                        <button type="button" onClick={() => setEditBillModal({ isOpen: false, data: null, password: '' })} style={{ flex: 1, height: '52px', background: '#f1f5f9', border: 'none', borderRadius: '12px', color: '#475569', fontSize: '1.05rem', fontWeight: 700, cursor: 'pointer' }}>Bỏ qua</button>
                        <button type="submit" style={{ flex: 2, height: '52px', background: '#10b981', border: 'none', borderRadius: '12px', color: '#fff', fontSize: '1.05rem', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 6px -1px rgba(16, 185, 129, 0.2)' }}>Cập Nhật Bill</button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

         {editPhieuModal.isOpen && createPortal(
            <div className="fm-modal-overlay">
               <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '500px', width: '90%', borderRadius: '20px', overflow: 'hidden', padding: 0 }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem 1.5rem', background: '#fff', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <h3 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b' }}>Sửa Phiếu {editPhieuModal.data?.loaiphieu === 'Thu' ? 'Thu' : 'Chi'}</h3>
                     <button type="button" className="tm-btn-icon" onClick={() => setEditPhieuModal({ isOpen: false, data: null, password: '' })} style={{ color: '#94a3b8' }}><X size={24} /></button>
                  </div>
                  <form onSubmit={handleSaveEditPhieu} style={{ padding: '1.5rem', background: '#fff' }}>
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '1.5rem' }}>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Ngày lập</label>
                           <input type="datetime-local" style={{ width: '100%', height: '48px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem', fontWeight: 600 }} value={editPhieuModal.data?.ngaylap ? editPhieuModal.data.ngaylap.slice(0, 16) : ''} onChange={e => setEditPhieuModal(p => ({ ...p, data: { ...p.data, ngaylap: e.target.value } }))} required />
                        </div>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Hạng mục</label>
                           <input type="text" style={{ width: '100%', height: '48px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem' }} value={editPhieuModal.data?.hangmucchi || ''} onChange={e => setEditPhieuModal(p => ({ ...p, data: { ...p.data, hangmucchi: e.target.value } }))} required />
                        </div>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Số tiền (VNĐ)</label>
                           <input type="text" style={{ width: '100%', height: '48px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1.1rem', fontWeight: 700, color: '#0ea5e9' }} value={fCur(editPhieuModal.data?.chiphi)} onChange={e => setEditPhieuModal(p => ({ ...p, data: { ...p.data, chiphi: pCur(e.target.value) } }))} required />
                        </div>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Hình thức thanh toán</label>
                           <select style={{ width: '100%', height: '48px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem' }} value={editPhieuModal.data?.hinhthuc || ''} onChange={e => setEditPhieuModal(p => ({ ...p, data: { ...p.data, hinhthuc: e.target.value } }))} required>
                              {walletsConfig.map(w => <option key={w.id} value={w.name}>{w.name}</option>)}
                           </select>
                        </div>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Ghi chú / Mô tả</label>
                           <textarea style={{ width: '100%', minHeight: '80px', padding: '12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '0.95rem', resize: 'none' }} value={editPhieuModal.data?.mota || ''} onChange={e => setEditPhieuModal(p => ({ ...p, data: { ...p.data, mota: e.target.value } }))} placeholder="Nhập mô tả..." />
                        </div>
                     </div>
                     <div style={{ display: 'flex', gap: '1rem' }}>
                        <button type="button" onClick={() => setEditPhieuModal({ isOpen: false, data: null, password: '' })} style={{ flex: 1, height: '52px', background: '#f1f5f9', border: 'none', borderRadius: '12px', color: '#475569', fontSize: '1.05rem', fontWeight: 700, cursor: 'pointer' }}>Bỏ qua</button>
                        <button type="submit" style={{ flex: 2, height: '52px', background: '#3b82f6', border: 'none', borderRadius: '12px', color: '#fff', fontSize: '1.05rem', fontWeight: 700, cursor: 'pointer' }}>Lưu Cập Nhật</button>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}


         <div style={{ position: 'fixed', left: 0, top: 0, width: '100%', height: '100%', overflow: 'hidden', opacity: 0.01, zIndex: -100, pointerEvents: 'none', background: '#ffffff' }}>
            <div id="download-invoice-node" style={{ position: 'relative', overflow: 'hidden', padding: '30px', background: 'white', color: '#000', width: '800px', fontFamily: 'Arial, sans-serif' }}>
               <div style={{ position: 'absolute', inset: 0, zIndex: 0, opacity: 0.2, pointerEvents: 'none', backgroundImage: `url("data:image/svg+xml,%3Csvg width='100' height='20' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 10 Q 25 20 50 10 T 100 10' fill='none' stroke='%230066cc' stroke-width='0.5'/%3E%3Cpath d='M0 5 Q 25 15 50 5 T 100 5' fill='none' stroke='%230066cc' stroke-width='0.3' opacity='0.5'/%3E%3C/svg%3E")`, backgroundRepeat: 'repeat' }} />
               <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-30deg)', fontSize: '60pt', fontWeight: 'bold', color: 'rgba(0, 102, 204, 0.05)', zIndex: 0, pointerEvents: 'none', whiteSpace: 'nowrap', textAlign: 'center', width: '150%' }}>
                  {config?.tencongty || 'ĐÃ THANH TOÁN'}
               </div>
               <div style={{ position: 'relative', zIndex: 1 }}>
                  <div style={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                     <div style={{ width: '180px', textAlign: 'left' }}>
                        <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '160px', maxHeight: '160px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                     </div>
                     <div style={{ flex: 1, textAlign: 'center' }}>
                        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 900, textTransform: 'uppercase' }}>{config?.tencongty || 'Tên Công Ty'}</h2>
                        <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Địa chỉ: {config?.diachicongty}</p>
                     </div>
                     <div style={{ width: '150px', textAlign: 'right', fontSize: '14px' }}>
                        <div>Mã HĐ: <b style={{ fontWeight: 950 }}>{downloadingInvoice?.mahd}</b></div>
                        <div>Ngày lập: <span style={{ fontWeight: 600 }}>{downloadingInvoice?.ngaylap ? new Date(downloadingInvoice.ngaylap).toLocaleDateString("vi-VN") : ""}</span></div>
                     </div>
                  </div>
                  <div style={{ textAlign: "center", fontWeight: "950", fontSize: "20pt", margin: "15px 0", color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>BIÊN LAI THU HỌC PHÍ</div>
                  <div style={{ fontSize: "14pt", lineHeight: "1.8", margin: '20px 0' }}>
                     <div style={{ display: "flex", justifyContent: "space-between", marginBottom: '5px' }}>
                        <div>Họ và tên: <b>{downloadingInvoice?.tenhv}</b></div>
                        <div>SĐT: <b>{downloadingInvoice?.sdt || ""}</b></div>
                     </div>
                     <div>Khóa học: <b>{downloadingInvoice?.tenlop}</b></div>
                     <div>Tháng đóng học phí/Thời lượng: <b>{downloadingInvoice?.thoiluong || "..."}</b></div>

                     <div style={{ marginTop: '5px' }}>Hình thức đóng tiền: <b>{downloadingInvoice?.hinhthuc || "..."}</b></div>
                     <hr style={{ border: 'none', borderTop: '1px solid #eee', margin: '15px 0' }} />
                     <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <div>Học phí: <b>{downloadingInvoice?.hocphi} đ</b></div>
                        <div>Giảm HP: <b>{downloadingInvoice?.giamhocphi} đ</b></div>
                        <div>{downloadingInvoice?.nocu && String(downloadingInvoice.nocu).startsWith('-') ? 'Tiền dư đối trừ' : 'Nợ cũ'}: <b>{downloadingInvoice?.nocu} đ</b></div>
                     </div>
                     {downloadingInvoice?.phuthu && downloadingInvoice.phuthu.length > 0 && (
                        <div style={{ marginTop: '5px', padding: '5px', background: '#f9fafb', borderRadius: '4px' }}>
                           {downloadingInvoice.phuthu.map((pt, i) => (
                              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12pt' }}>
                                 <span>+ {pt.name || 'Phụ thu'}:</span><b>{fCur(pt.amount)} đ</b>
                              </div>
                           ))}
                        </div>
                     )}
                     {downloadingInvoice?.deductionSum > 0 && (
                        <div style={{ marginTop: '5px', padding: '8px', background: '#ecfdf5', borderRadius: '4px', color: '#065f46', fontSize: '11pt' }}>
                           <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>- Hoàn trả tiền ăn (Nghỉ liên tiếp ≥3 ngày):</span><b>-{fCur(downloadingInvoice?.actualMealRefund || 0)} đ</b>
                           </div>
                           <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
                              <span>- Hoàn trả học phí (Nghỉ liên tiếp ≥6 ngày):</span><b>-{fCur(Math.round(downloadingInvoice?.actualTuitionRefund || 0))} đ</b>
                           </div>
                           {(Number(downloadingInvoice?.ngoaiKhoaDeduction) || 0) > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
                                 <span>- Trừ tiền dã ngoại tháng trước:</span><b>-{fCur(downloadingInvoice?.ngoaiKhoaDeduction || 0)} đ</b>
                              </div>
                           )}
                        </div>
                     )}
                     <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", marginTop: '5px' }}>
                        <div>Tổng cộng: <b>{downloadingInvoice?.tongcong} đ</b></div>
                        <div>Đã đóng: <b style={{ color: '#059669' }}>{downloadingInvoice?.dadong} đ</b></div>
                        <div>Còn lại: <b style={{ color: '#dc2626' }}>{downloadingInvoice?.conno} đ</b></div>
                     </div>
                     <div style={{ marginTop: '10px' }}>Ghi chú: {downloadingInvoice?.ghichu || ""}</div>
                  </div>
                  <div style={{ marginTop: 40, fontSize: "12pt", display: "flex", justifyContent: "space-between" }}>
                     <div>Facebook: Trường Lá - E Skills School <br />SĐT/Zalo: {config?.sdtcongty}</div>
                     <div style={{ textAlign: "center" }}>Nhân viên thu tiền <br /><br /><br /><b>{downloadingInvoice?.nhanvien}</b></div>
                  </div>
               </div>
            </div>
         </div>
         {previewImg && (
            <div className="sp-modal-overlay" onClick={() => setPreviewImg(null)} style={{ zIndex: 3000, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', padding: '15px' }}>
               <div className="sp-success-modal animate-slide-up" onClick={e => e.stopPropagation()} style={{ padding: '20px', maxWidth: '100%', width: '450px', background: 'white', borderRadius: '12px', position: 'relative' }}>
                  <button onClick={() => setPreviewImg(null)} style={{ position: 'absolute', right: 10, top: 10, border: 'none', background: 'transparent', cursor: 'pointer' }}><X size={20} /></button>
                  <p style={{ textAlign: 'center', fontWeight: 'bold', marginBottom: '10px', color: '#0369a1', fontSize: '1rem' }}>NHẤN GIỮ HÌNH ĐỂ LƯU / CHIA SẺ HÓA ĐƠN</p>
                  <img src={previewImg} alt="Preview Invoice" style={{ width: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                  <div style={{ marginTop: '15px', textAlign: 'center' }}>
                     <button style={{ width: '100%', padding: '10px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 'bold' }} onClick={() => setPreviewImg(null)}>HOÀN TẤT</button>
                  </div>
               </div>
            </div>
         )}

         {/* HIDDEN TEMPLATE FOR NOTICE PNG EXPORT - FinanceManager */}
         <div style={{ position: 'fixed', left: 0, top: 0, width: '100%', height: '100%', overflow: 'hidden', opacity: 0.01, zIndex: -100, pointerEvents: 'none', background: '#ffffff' }}>
            <div id="download-notice-node-fm" data-notice-id={downloadingNotice?.mahd || ''} style={{ width: '800px', background: '#fff', padding: '30px', boxSizing: 'border-box', display: 'block', opacity: 0.01 }}>
               {/* HEADER */}
               <div style={{ marginBottom: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ width: '180px', textAlign: 'left' }}>
                     <img crossOrigin="anonymous" src={config?.logo || '/logo.png'} alt="logo" style={{ maxWidth: '160px', maxHeight: '100px', objectFit: 'contain' }} onError={(e) => { e.target.src = '/logo.png'; }} />
                  </div>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                     <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 900, textTransform: 'uppercase' }}>{config?.tencongty || 'Tên Trường'}</h3>
                     <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Địa chỉ: {config?.diachicongty}</p>
                     <p style={{ margin: '4px 0', fontSize: '14px', fontWeight: 600, color: '#4b5563' }}>Số điện thoại: {config?.sdtcongty}</p>
                  </div>
                  <div style={{ width: '150px', textAlign: 'right', fontSize: '14px' }}>
                     <div>Mã TB: <b style={{ fontWeight: 950 }}>{downloadingNotice?.mahd}</b></div>
                     <div>Ngày lập: <span style={{ fontWeight: 600 }}>{downloadingNotice ? new Date(downloadingNotice.ngaylap).toLocaleDateString('vi-VN') : '...'}</span></div>
                  </div>
               </div>

               {/* TITLE */}
               <div style={{ textAlign: 'center', fontWeight: '950', fontSize: '24pt', margin: '20px 0', color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>
                  THÔNG BÁO THU HỌC PHÍ
               </div>

               {/* INFO */}
               <div style={{ fontSize: '15pt', lineHeight: '1.9', color: '#000' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                     <div>Họ và tên học sinh: <b style={{ fontWeight: 950, fontSize: '18pt' }}>{downloadingNotice?.tenhv}</b></div>
                     <div>Mã HS: <b style={{ fontWeight: 950, fontSize: '18pt' }}>{downloadingNotice?.mahv}</b></div>
                  </div>

                  {/* FEES BOX */}
                  <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '16px', padding: '24px', marginTop: '15px', lineHeight: '1.6' }}>
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16pt', marginBottom: '10px', color: '#1e293b' }}>
                        <div style={{ fontWeight: 600 }}>Học phí:</div>
                        <div style={{ fontWeight: 900 }}>{downloadingNotice?.hocphi}</div>
                     </div>

                     {parseInt(String(downloadingNotice?.giamhocphi).replace(/\D/g, '')) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16pt', marginBottom: '10px', color: '#1e293b' }}>
                           <div style={{ fontWeight: 600 }}>Giảm trừ:</div>
                           <div style={{ fontWeight: 900 }}>{downloadingNotice?.giamhocphi}</div>
                        </div>
                     )}

                     {downloadingNotice?.phuthu && downloadingNotice.phuthu.length > 0 && (
                        <>
                           <div style={{ borderTop: '1px solid #bae6fd', margin: '15px 0' }}></div>
                           {downloadingNotice.phuthu.map((pt, i) => (
                              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15pt', marginBottom: '8px', color: '#475569' }}>
                                 <div style={{ fontStyle: 'italic' }}>+ {pt.name || 'Phụ thu'}:</div>
                                 <div style={{ fontWeight: 700 }}>{fCur(pt.amount)} đ</div>
                              </div>
                           ))}
                        </>
                     )}

                     {(parseInt(String(downloadingNotice?.actualMealRefund).replace(/\D/g, '')) > 0 || parseInt(String(downloadingNotice?.actualTuitionRefund).replace(/\D/g, '')) > 0 || parseInt(String(downloadingNotice?.ngoaiKhoaDeduction).replace(/\D/g, '')) > 0) && (
                        <>
                           <div style={{ borderTop: '1px solid #bae6fd', margin: '15px 0' }}></div>
                           {parseInt(String(downloadingNotice?.actualMealRefund).replace(/\D/g, '')) > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15pt', marginBottom: '8px', color: '#475569' }}>
                                 <div style={{ fontStyle: 'italic' }}>- Hoàn trả tiền ăn:</div>
                                 <div style={{ fontWeight: 700 }}>-{downloadingNotice?.actualMealRefund} đ</div>
                              </div>
                           )}
                           {parseInt(String(downloadingNotice?.actualTuitionRefund).replace(/\D/g, '')) > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15pt', color: '#475569' }}>
                                 <div style={{ fontStyle: 'italic' }}>- Hoàn trả tiền học:</div>
                                 <div style={{ fontWeight: 700 }}>-{downloadingNotice?.actualTuitionRefund} đ</div>
                              </div>
                           )}
                           {parseInt(String(downloadingNotice?.ngoaiKhoaDeduction).replace(/\D/g, '')) > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15pt', color: '#475569', marginTop: '8px' }}>
                                 <div style={{ fontStyle: 'italic' }}>- Trừ tiền dã ngoại tháng trước:</div>
                                 <div style={{ fontWeight: 700 }}>-{downloadingNotice?.ngoaiKhoaDeduction} đ</div>
                              </div>
                           )}
                        </>
                     )}

                     <div style={{ borderTop: '2.5px solid #0369a1', margin: '18px 0 12px 0' }}></div>
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '22pt', fontWeight: 900, color: '#0369a1' }}>
                        <div>TỔNG CỘNG:</div>
                        <div>{downloadingNotice?.tongcong} VNĐ</div>
                     </div>
                  </div>

                  <div style={{ marginTop: '20px', fontSize: '15pt', color: '#1e293b', lineHeight: '1.8' }}>
                     <div style={{ marginBottom: '5px' }}>Khóa học: <b style={{ fontWeight: 900 }}>{downloadingNotice?.tenlop}</b></div>
                     <div style={{ marginBottom: '5px' }}>Thời lượng: <b style={{ fontWeight: 900 }}>{downloadingNotice?.thoiluong || '...'}</b></div>
                     {downloadingNotice?.ghichu && (
                        <div style={{ marginTop: '10px' }}>Ghi chú: <b style={{ fontWeight: 800 }}>{downloadingNotice?.ghichu}</b></div>
                     )}
                  </div>

                  {/* QR SECTION */}
                  {downloadingNotice?.qrUrl && (
                     <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', marginTop: '10px' }}>
                        <div style={{ fontWeight: '950', fontSize: '14pt', marginBottom: '10px', textAlign: 'right', width: '100%' }}>Hình thức thanh toán: <span style={{ color: '#000' }}>{downloadingNotice?.hinhthuc}</span></div>
                        <div style={{ textAlign: 'center' }}>
                           <img key={downloadingNotice?.qrUrl} data-role="notice-qr" crossOrigin="anonymous" src={downloadingNotice?.qrUrl} alt="Mã QR" style={{ width: '280px', height: '280px', borderRadius: '12px', border: '4px solid #000' }} />
                           <div style={{ fontSize: '12pt', textAlign: 'center', marginTop: '8px', color: '#000', fontWeight: 950 }}>QUÉT MÃ QR ĐỂ THANH TOÁN</div>
                        </div>
                     </div>
                  )}
               </div>

               {/* FOOTER */}
               <div style={{ marginTop: 20, fontSize: '15pt', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <div style={{ lineHeight: '1.6' }}>
                     Facebook: {config?.tencongty}<br />
                     Hotline: <b style={{ fontWeight: 900 }}>{config?.sdtcongty}</b><br />
                     Nhân viên: <b style={{ fontWeight: 950 }}>{downloadingNotice?.nhanvien}</b>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '12pt', fontStyle: 'italic', opacity: 0.8 }}>
                     (Xác nhận)
                  </div>
               </div>
            </div>
         </div>

         {/* EDIT SALARY MODAL */}
         {editSalaryModal.isOpen && editSalaryModal.item && createPortal(
            <div className="fm-modal-overlay">
               <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '520px', width: '90%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', borderRadius: '20px', overflow: 'hidden', background: '#fff' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                     <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#0f172a', fontWeight: 800 }}>Sửa Phiếu Lương #{editSalaryModal.item.maphieuluong || editSalaryModal.item.id}</h3>
                     <button onClick={() => setEditSalaryModal({ isOpen: false, item: null, thang: '', thucnhan: '', hinhthuc: '' })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>
                  </div>
                  <div className="fm-modal-body" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', flex: 1 }}>
                     <div style={{ background: '#f8fafc', padding: '0.9rem 1rem', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                        <span style={{ color: '#64748b' }}>Nhân viên:</span>
                        <span style={{ fontWeight: 800, color: '#0f172a', textAlign: 'right' }}>{editSalaryModal.item.tennv} ({editSalaryModal.item.manv})</span>
                     </div>

                     <div>
                        <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>🗓️ Kỳ lương (MM/YYYY):</label>
                        <input
                           type="text"
                           value={editSalaryModal.thang}
                           placeholder="VD: 10/2026"
                           onChange={(e) => setEditSalaryModal(prev => ({ ...prev, thang: e.target.value }))}
                           style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '1rem', boxSizing: 'border-box' }}
                        />
                     </div>

                     <div>
                        <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>💵 Số tiền thực nhận (VNĐ):</label>
                        <input
                           type="text"
                           inputMode="numeric"
                           value={editSalaryModal.thucnhan}
                           placeholder="VD: 6103000"
                           onChange={(e) => setEditSalaryModal(prev => ({ ...prev, thucnhan: e.target.value }))}
                           style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '1rem', boxSizing: 'border-box', fontWeight: 700, color: '#2563eb' }}
                        />
                        <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>
                           = <b style={{ color: '#2563eb' }}>{fCur(pCurInput(editSalaryModal.thucnhan))} ₫</b>
                           {String(editSalaryModal.thucnhan ?? '').trim() !== '' && pCur(editSalaryModal.item.tongkhautru) > 0 && (
                              <> • Tổng thu nhập sẽ thành <b>{fCur(pCur(editSalaryModal.item.tongthunhap) + (pCurInput(editSalaryModal.thucnhan) - pCur(editSalaryModal.item.thucnhan)))} ₫</b></>
                           )}
                        </div>
                     </div>

                     <div>
                        <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>💳 Hình thức chuyển khoản / Ví chi:</label>
                        <select
                           value={editSalaryModal.hinhthuc}
                           onChange={(e) => setEditSalaryModal(prev => ({ ...prev, hinhthuc: e.target.value }))}
                           style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '1rem', boxSizing: 'border-box' }}
                        >
                           {walletsConfig.length === 0 && <option value="Tiền mặt">Tiền mặt</option>}
                           {walletsConfig.map(w => (
                              <option key={w.id} value={w.name}>{w.name}</option>
                           ))}
                           {editSalaryModal.hinhthuc && !walletsConfig.some(w => w.name === editSalaryModal.hinhthuc) && (
                              <option value={editSalaryModal.hinhthuc}>{editSalaryModal.hinhthuc}</option>
                           )}
                        </select>
                     </div>

                     {editSalaryModal.item.trangthai === 'Đã chi' && (
                        <div style={{ fontSize: '0.8rem', color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '0.6rem 0.8rem', borderRadius: '8px', lineHeight: 1.4 }}>
                           Phiếu này đã được duyệt chi. Thay đổi số tiền sẽ làm thay đổi số liệu chi lương đã ghi nhận.
                        </div>
                     )}
                  </div>
                  <div className="fm-modal-footer" style={{ padding: '1rem 1.5rem', borderTop: '1px solid #f1f5f9', display: 'flex', gap: '10px', justifyContent: 'flex-end', background: '#f8fafc', flexShrink: 0 }}>
                     <button onClick={() => setEditSalaryModal({ isOpen: false, item: null, thang: '', thucnhan: '', hinhthuc: '' })} style={{ padding: '0.6rem 1.2rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer', fontWeight: 600 }}>Hủy</button>
                     <button onClick={handleSaveSalaryEdit} style={{ padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', background: '#f59e0b', color: 'white', cursor: 'pointer', fontWeight: 700 }}>Lưu thay đổi</button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* APPROVE SALARY MODAL */}
         {approveSalaryModal.isOpen && approveSalaryModal.item && createPortal(
            <div className="fm-modal-overlay">
               <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '500px', width: '90%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', borderRadius: '20px', overflow: 'hidden', background: '#fff' }}>
                  <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                     <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#0f172a', fontWeight: 800 }}>Duyệt Chi Lương Nhân Viên</h3>
                     <button onClick={() => setApproveSalaryModal({ isOpen: false, item: null, wallet: '' })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>
                  </div>
                  <div className="fm-modal-body" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', flex: 1 }}>
                     <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                           <span style={{ color: '#64748b' }}>Nhân viên:</span>
                           <span style={{ fontWeight: 800, color: '#0f172a' }}>{approveSalaryModal.item.tennv} ({approveSalaryModal.item.manv})</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                           <span style={{ color: '#64748b' }}>Kỳ lương:</span>
                           <span style={{ fontWeight: 700 }}>Tháng {approveSalaryModal.item.thang}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                           <span style={{ color: '#64748b' }}>Tổng thu nhập:</span>
                           <span style={{ fontWeight: 700, color: '#10b981' }}>{fCur(approveSalaryModal.item.tongthunhap)} ₫</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                           <span style={{ color: '#64748b' }}>Tổng khấu trừ:</span>
                           <span style={{ fontWeight: 700, color: '#ef4444' }}>{fCur(approveSalaryModal.item.tongkhautru)} ₫</span>
                        </div>
                        <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '8px', marginTop: '8px', display: 'flex', justifyContent: 'space-between' }}>
                           <span style={{ fontWeight: 800, color: '#0f172a' }}>Thực nhận chi trả:</span>
                           <span style={{ fontWeight: 900, color: '#2563eb', fontSize: '1.2rem' }}>{fCur(approveSalaryModal.item.thucnhan)} ₫</span>
                        </div>
                     </div>

                     <div>
                        <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>💳 Chọn nguồn quỹ / Ví thanh toán:</label>
                        <select
                           value={approveSalaryModal.wallet}
                           onChange={(e) => setApproveSalaryModal(prev => ({ ...prev, wallet: e.target.value }))}
                           style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '1rem' }}
                        >
                           {walletsConfig.length === 0 && <option value="Tiền mặt">Tiền mặt</option>}
                           {walletsConfig.map(w => (
                              <option key={w.id} value={w.name}>{w.name}</option>
                           ))}
                        </select>
                     </div>
                  </div>
                  <div className="fm-modal-footer" style={{ padding: '1rem 1.5rem', borderTop: '1px solid #f1f5f9', display: 'flex', gap: '10px', justifyContent: 'flex-end', background: '#f8fafc', flexShrink: 0 }}>
                     <button onClick={() => setApproveSalaryModal({ isOpen: false, item: null, wallet: '' })} style={{ padding: '0.6rem 1.2rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer', fontWeight: 600 }}>Hủy</button>
                     <button onClick={async () => {
                        try {
                           setLoading(true);
                           const slip = approveSalaryModal.item;
                           const targetWallet = approveSalaryModal.wallet || walletsConfig[0]?.name || 'Tiền mặt';
                           const idField = slip.maphieuluong ? 'maphieuluong' : 'id';
                           const idVal = slip.maphieuluong || slip.id;

                           let luongRes = await supabase
                              .from('tbl_luong')
                              .update({
                                 trangthai: 'Đã chi',
                                 hinhthuc: targetWallet,
                                 ngayduyet: new Date().toISOString(),
                                 nguoiduyet: currentUser?.tennv || currentUser?.manv || 'Quản lý'
                              })
                              .eq(idField, idVal);

                           if (luongRes.error && (luongRes.error.message || '').toLowerCase().includes('schema cache')) {
                              luongRes = await baseSupabase
                                 .from('tbl_luong')
                                 .update({
                                    trangthai: 'Đã chi',
                                    hinhthuc: targetWallet,
                                    ngayduyet: new Date().toISOString(),
                                    nguoiduyet: currentUser?.tennv || currentUser?.manv || 'Quản lý'
                                 })
                                 .eq(idField, idVal);
                           }

                           if (luongRes.error) throw luongRes.error;


                           await insertLog(`[DUYỆT CHI LƯƠNG] Mã phiếu: ${idVal} | NV: ${slip.tennv} | Số tiền: ${fCur(slip.thucnhan)}đ | Ví chi: ${targetWallet}`);
                           alert(`Đã duyệt chi lương thành công cho NV ${slip.tennv}!`);

                           setApproveSalaryModal({ isOpen: false, item: null, wallet: '' });
                           fetchData();
                           fetchBalances();
                        } catch (err) {
                           console.error('Lỗi duyệt chi lương:', err);
                           alert('Lỗi duyệt chi lương: ' + (err.message || 'Lỗi không xác định'));
                        } finally {
                           setLoading(false);
                        }
                     }} style={{ padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', background: '#10b981', color: 'white', cursor: 'pointer', fontWeight: 700 }}>Xác nhận Duyệt Chi</button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* VIEW / PRINT SALARY SLIP MODAL */}
         {viewSalarySlipModal.isOpen && viewSalarySlipModal.item && createPortal(
            <div className="fm-modal-overlay print-salary-slip-modal" style={{ zIndex: 3000 }}>
               <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '750px', width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', borderRadius: '20px', overflow: 'hidden', background: '#ffffff', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)' }}>
                  <div className="fm-modal-header no-print" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0, background: '#ffffff' }}>
                     <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#0f172a', fontWeight: 800 }}>Chi Tiết Phiếu Lương #{viewSalarySlipModal.item.maphieuluong || viewSalarySlipModal.item.id}</h3>
                     <button onClick={() => setViewSalarySlipModal({ isOpen: false, item: null })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', padding: '4px' }}><X size={20} /></button>
                  </div>
                  <div className="fm-modal-body" style={{ padding: '1.25rem', overflowY: 'auto', flex: 1, background: '#f8fafc' }}>
                     <div className="print-salary-slip-paper" style={{ border: '2px solid #000', padding: '0', background: 'white', fontFamily: 'Arial, sans-serif', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ background: '#b4c6e7', padding: '10px', textAlign: 'center', borderBottom: '2px solid #000' }}>
                           <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#000' }}>PHIẾU LƯƠNG NHÂN VIÊN - {(config?.tencongty || 'TRƯỜNG MẦM NON').toUpperCase()}</h3>
                        </div>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                           <tbody>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', width: '40%' }}>Tháng</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{viewSalarySlipModal.item.thang}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Mã nhân viên</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', color: '#2563eb' }}>{viewSalarySlipModal.item.manv}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Họ và tên</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>{viewSalarySlipModal.item.tennv}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Chức vụ</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{viewSalarySlipModal.item.chucvu}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Ngày công</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{viewSalarySlipModal.item.ngaycong || (Array.isArray(viewSalarySlipModal.item.phucap_khac) ? viewSalarySlipModal.item.phucap_khac.find(i => i && i._meta)?.ngaycong : '') || '—'}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Ngày nghỉ phép</td><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{viewSalarySlipModal.item.ngaynghiphep || (Array.isArray(viewSalarySlipModal.item.phucap_khac) ? viewSalarySlipModal.item.phucap_khac.find(i => i && i._meta)?.ngaynghiphep : '') || '—'}</td></tr>

                              <tr style={{ background: '#e9edf4', fontWeight: 900 }}><td colSpan="2" style={{ border: '1px solid #000', padding: '6px 10px' }}>KHOẢN THU</td></tr>
                              {pCur(viewSalarySlipModal.item.luongcoban) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>LƯƠNG CƠ BẢN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.luongcoban)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.chuyencan) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>CHUYÊN CẦN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.chuyencan)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.phucap_bhxh) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP BHXH/BHYT/BHTN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_bhxh)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.phucap_trachnhiem) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP TRÁCH NHIỆM</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_trachnhiem)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.phucap_kidscamp) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP KIDS CAMP</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_kidscamp)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.phucap_dilai) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP ĐI LẠI</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_dilai)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.phucap_chuyenmon) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP CHUYÊN MÔN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_chuyenmon)} ₫</td></tr>}
                              {Array.isArray(viewSalarySlipModal.item.phucap_khac) ? (
                                 viewSalarySlipModal.item.phucap_khac.filter(i => i && !i._meta && pCur(i.sotien) > 0).map((i, idx) => (
                                    <tr key={`v-pc-${idx}`}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{(i.ten || 'PHỤ CẤP KHÁC').toUpperCase()}</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(i.sotien)} ₫</td></tr>
                                 ))
                              ) : (
                                 pCur(viewSalarySlipModal.item.phucap_khac) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>PHỤ CẤP KHÁC</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.phucap_khac)} ₫</td></tr>
                              )}
                              {pCur(viewSalarySlipModal.item.thuongle) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>THƯỞNG LỄ/TẾT</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.thuongle)} ₫</td></tr>}
                              {pCur(viewSalarySlipModal.item.tangluong) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TĂNG LƯƠNG</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.tangluong)} ₫</td></tr>}
                              <tr style={{ background: '#f8fafc', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TỔNG THU NHẬP</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#10b981' }}>{fCur(viewSalarySlipModal.item.tongthunhap)} ₫</td></tr>

                              {pCur(viewSalarySlipModal.item.tongkhautru) > 0 && (
                                 <>
                                    <tr style={{ background: '#e9edf4', fontWeight: 900 }}><td colSpan="2" style={{ border: '1px solid #000', padding: '6px 10px' }}>KHOẢN KHẤU TRỪ</td></tr>
                                    {pCur(viewSalarySlipModal.item.khautru_bhxh) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>KHẤU TRỪ BHXH/BHYT/BHTN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.khautru_bhxh)} ₫</td></tr>}
                                    {pCur(viewSalarySlipModal.item.tamung) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>Tạm ứng</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.tamung)} ₫</td></tr>}
                                    {pCur(viewSalarySlipModal.item.khautru_khac) > 0 && <tr><td style={{ border: '1px solid #000', padding: '6px 10px' }}>Khấu trừ khác</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(viewSalarySlipModal.item.khautru_khac)} ₫</td></tr>}
                                    {Array.isArray(viewSalarySlipModal.item.khautru_khac2) && (
                                       viewSalarySlipModal.item.khautru_khac2.filter(i => i && pCur(i.sotien) > 0).map((i, idx) => (
                                          <tr key={`v-kt-${idx}`}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>{(i.ten || 'KHẤU TRỪ KHÁC').toUpperCase()}</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right' }}>{fCur(i.sotien)} ₫</td></tr>
                                       ))
                                    )}
                                    <tr style={{ background: '#f8fafc', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px' }}>TỔNG KHẤU TRỪ</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#ef4444' }}>{fCur(viewSalarySlipModal.item.tongkhautru)} ₫</td></tr>
                                 </>
                              )}

                              <tr style={{ background: '#fef3c7', fontWeight: 900 }}><td style={{ border: '1px solid #000', padding: '6px 10px', fontSize: '1rem' }}>THỰC NHẬN</td><td style={{ border: '1px solid #000', padding: '6px 10px', textAlign: 'right', color: '#2563eb', fontSize: '1.05rem' }}>{fCur(viewSalarySlipModal.item.thucnhan)} ₫</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold' }}>Bằng chữ</td><td style={{ border: '1px solid #000', padding: '6px 10px', fontStyle: 'italic' }}>{viewSalarySlipModal.item.bangchu || (READ_NUMBER_VN(pCur(viewSalarySlipModal.item.thucnhan)) + ' đồng')}</td></tr>
                              <tr><td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', verticalAlign: 'top' }}>Ghi chú</td><td style={{ border: '1px solid #000', padding: '6px 10px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{viewSalarySlipModal.item.ghichu && viewSalarySlipModal.item.ghichu.trim() ? viewSalarySlipModal.item.ghichu : 'Không có'}</td></tr>
                              {(() => {
                                 const stk = nvStkMap[viewSalarySlipModal.item.manv];
                                 const qrUrl = generateEmployeeBankQRUrl(stk, viewSalarySlipModal.item.tennv, {
                                    amount: pCur(viewSalarySlipModal.item.thucnhan),
                                    infoText: `Thanh toán lương tháng ${viewSalarySlipModal.item.thang || ''}`
                                 });
                                 if (!qrUrl) return null;
                                 const bank = parseEmployeeBankAccount(stk);
                                 return (
                                    <tr>
                                       <td style={{ border: '1px solid #000', padding: '6px 10px', fontWeight: 'bold', verticalAlign: 'top' }}>QR nhận lương</td>
                                       <td style={{ border: '1px solid #000', padding: '6px 10px' }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                             <img src={qrUrl} alt="Mã QR tài khoản nhân viên" style={{ width: '170px', height: '170px', border: '1px solid #000', borderRadius: '6px', objectFit: 'contain', background: '#fff' }} />
                                             <div style={{ fontSize: '0.85rem', lineHeight: 1.5 }}>
                                                <div style={{ fontWeight: 700 }}>QUÉT MÃ QR ĐỂ CHUYỂN KHOẢN LƯƠNG</div>
                                                <div>STK: <b>{bank?.accNo}</b></div>
                                                <div>Ngân hàng (BIN): <b>{bank?.bankId}</b></div>
                                             </div>
                                          </div>
                                       </td>
                                    </tr>
                                 );
                              })()}
                           </tbody>
                        </table>
                     </div>
                  </div>
                  <div className="fm-modal-footer no-print" style={{ padding: '0.85rem 1.25rem', borderTop: '1px solid #f1f5f9', display: 'flex', gap: '10px', justifyContent: 'flex-end', background: '#ffffff', flexShrink: 0 }}>
                     <button onClick={() => setViewSalarySlipModal({ isOpen: false, item: null })} style={{ padding: '0.6rem 1.2rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer', fontWeight: 600 }}>Đóng</button>
                     <button onClick={() => { window.print(); }} style={{ padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', background: '#3b82f6', color: 'white', cursor: 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}><Printer size={16} /> In Phiếu</button>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* MODAL XUẤT HÓA ĐƠN ĐỎ MẮT BÃO (ĐÃ CÔ LẬP TRÁNH LAG KHI GÕ TEXT) */}
         {matbaoModal.isOpen && (
            <MatbaoInvoiceModal
               isOpen={matbaoModal.isOpen}
               onClose={() => setMatbaoModal({ isOpen: false, data: null })}
               initialData={matbaoModal.data}
               templates={matbaoTemplates}
               onOpenConfig={() => setMatbaoConfigModal({ isOpen: true, data: getMatBaoConfig(config) })}
               onSuccess={(mahd) => {
                  setData(prevData => prevData.map(item =>
                     item.mahd === mahd ? { ...item, daxuathddo: true } : item
                  ));
               }}
            />
         )}

         {/* MODAL CẤU HÌNH KẾT NỐI MẮT BÃO */}
         {matbaoConfigModal.isOpen && document.body && createPortal(
            <div className="fm-modal-overlay" style={{ zIndex: 100005, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}>
               <div className="fm-modal animate-slide-up" style={{ maxWidth: '520px', width: '90%', background: 'white', borderRadius: '16px', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)', overflow: 'hidden' }}>
                  <div className="fm-modal-header" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
                     <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#1e293b', fontWeight: 800 }}>Cấu Hình Tài Khoản Mắt Bão (MIFI)</h3>
                     <button type="button" onClick={() => setMatbaoConfigModal({ isOpen: false, data: matbaoConfigModal.data })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
                  </div>
                  <form onSubmit={handleSaveMatbaoConfig} style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Base API URL (*)</label>
                        <input type="text" required value={matbaoConfigModal.data?.baseUrl || ''} onChange={e => setMatbaoConfigModal(prev => ({ ...prev, data: { ...prev.data, baseUrl: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }} placeholder="https://demo-api-hddt.matbao.in:11443" />
                     </div>
                     <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Mã số thuế (*)</label>
                           <input type="text" required value={matbaoConfigModal.data?.mst || ''} onChange={e => setMatbaoConfigModal(prev => ({ ...prev, data: { ...prev.data, mst: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }} placeholder="0302712571-999" />
                        </div>
                        <div>
                           <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Tên đăng nhập (*)</label>
                           <input type="text" required value={matbaoConfigModal.data?.username || ''} onChange={e => setMatbaoConfigModal(prev => ({ ...prev, data: { ...prev.data, username: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }} placeholder="admin" />
                        </div>
                     </div>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Mật khẩu (*)</label>
                        <input type="password" required value={matbaoConfigModal.data?.password || ''} onChange={e => setMatbaoConfigModal(prev => ({ ...prev, data: { ...prev.data, password: e.target.value } }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }} placeholder="Mật khẩu tài khoản API" />
                     </div>
                     <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '0.6rem 0.75rem', fontSize: '0.8rem', color: '#1e40af', lineHeight: 1.5 }}>
                        Mẫu số, ký hiệu mẫu, loại hóa đơn (Nháp / Phát hành) và hình thức thanh toán được cấu hình tại <b>Cấu hình hệ thống → Hóa Đơn Điện Tử Mắt Bão</b>.
                     </div>
                     <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                        <button type="button" onClick={() => {
                           const defaultCfg = resetMatBaoConfig();
                           setMatbaoConfigModal(prev => ({ ...prev, data: defaultCfg }));
                           alert('Đã khôi phục về cấu hình mặc định từ file .env!');
                        }} style={{ padding: '0.6rem 1rem', borderRadius: '8px', border: '1px dashed #94a3b8', background: '#f8fafc', color: '#64748b', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                           Khôi phục về .env
                        </button>
                        <div style={{ display: 'flex', gap: '10px' }}>
                           <button type="button" onClick={() => setMatbaoConfigModal({ isOpen: false, data: matbaoConfigModal.data })} style={{ padding: '0.6rem 1.2rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', cursor: 'pointer', fontWeight: 600 }}>Hủy</button>
                           <button type="submit" style={{ padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', background: '#2563eb', color: 'white', cursor: 'pointer', fontWeight: 700 }}>Lưu Cấu Hình</button>
                        </div>
                     </div>
                  </form>
               </div>
            </div>,
            document.body
         )}

      </div>
   );
}
