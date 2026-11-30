import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useConfig } from '../ConfigContext';
import { createPortal } from 'react-dom';
import { supabase, generateId, insertLog } from '../supabase';
import {
   Search, Plus, TrendingDown, Package, ShoppingCart,
   Activity, GraduationCap, DownloadCloud, Trash2, CheckCircle2, X,
   Printer, History, Clock, Edit2, Receipt
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { getQRUrl } from '../utils/qrHelper';
import { fetchImageAsBase64 } from '../utils/qrImage';
import * as XLSX from 'xlsx-js-style';

import './FinanceManager.css';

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
const calcTotal = (val) => {
   if (!val) return 0;
   if (typeof val === 'number') return val;
   if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
         try {
            const arr = JSON.parse(val);
            if (Array.isArray(arr)) return arr.reduce((sum, item) => sum + (pCur(item.amount) || 0), 0);
            if (typeof arr === 'object' && arr !== null) return pCur(arr.amount) || 0;
         } catch (e) { }
      }
      return pCur(val) || 0;
   }
   if (Array.isArray(val)) return val.reduce((sum, item) => sum + (pCur(item.amount) || 0), 0);
   return pCur(val) || 0;
};
const isDeleted = (item) => {
   if (!item) return false;
   if (typeof item.daxoa === 'string') return item.daxoa?.toLowerCase() === 'đã xóa';
   if (item.daxoa === true) return true;
   if (typeof item.trangthai === 'string') return item.trangthai?.toLowerCase() === 'đã xóa';
   return false;
};
const safeParse = (arr) => (arr || []).filter(item => !isDeleted(item));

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

const ConfirmActionModal = ({ isOpen, title, message, actionType, onCancel, onConfirm, requirePassword = true }) => {
   const [password, setPassword] = useState('');

   useEffect(() => {
      if (isOpen) setPassword('');
   }, [isOpen]);

   if (!isOpen) return null;

   return createPortal(
      <div className="fm-modal-overlay" style={{ zIndex: 1200 }}>
         <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '450px', width: '90%', padding: '2rem', borderRadius: '24px', textAlign: 'center', position: 'relative' }}>
            <button onClick={onCancel} style={{ position: 'absolute', top: '1.25rem', right: '1.25rem', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={24} /></button>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.5rem' }}>
               {actionType && actionType.includes('DELETE') ? (
                  <div style={{ background: '#fef2f2', padding: '1.5rem', borderRadius: '50%', color: '#ef4444' }}>
                     <Trash2 size={40} />
                  </div>
               ) : (
                  <div style={{ background: '#dcfce3', padding: '1.5rem', borderRadius: '50%', color: '#22c55e' }}>
                     <CheckCircle2 size={40} />
                  </div>
               )}
            </div>
            <h3 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '1rem', color: '#0f172a' }}>
               {title}
            </h3>
            <p style={{ color: '#64748b', fontSize: '1.05rem', lineHeight: '1.6', marginBottom: '2rem', padding: '0 10px' }}>
               {message}
            </p>

            {actionType && requirePassword && (
               <div style={{ marginBottom: '2rem', textAlign: 'left' }}>
                  <label style={{ display: 'block', marginBottom: '0.75rem', fontWeight: 700, color: '#334155', fontSize: '1rem' }}>Xác nhận mật khẩu:</label>
                  <input
                     type="password"
                     autoFocus
                     value={password}
                     onChange={(e) => setPassword(e.target.value)}
                     onKeyDown={(e) => e.key === 'Enter' && onConfirm(password)}
                     placeholder="Mật khẩu của bạn..."
                     style={{ width: '100%', height: '52px', padding: '0 1rem', borderRadius: '14px', border: '1px solid #e2e8f0', fontSize: '1rem', transition: 'border-color 0.2s' }}
                  />
               </div>
            )}

            <div style={{ display: 'flex', gap: '1.25rem' }}>
               <button onClick={onCancel} style={{ flex: 1, height: '56px', borderRadius: '16px', background: 'white', border: '1px solid #e2e8f0', color: '#475569', fontSize: '1.1rem', fontWeight: 700, cursor: 'pointer' }}>Quay lại</button>
               <button onClick={() => onConfirm(password)} style={{ flex: 1, height: '56px', borderRadius: '16px', background: '#22c55e', border: 'none', color: 'white', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 15px -3px rgba(34, 197, 94, 0.4)' }}>Đồng ý</button>
            </div>
         </div>
      </div>,
      document.body
   );
};

const EditInvoiceModal = ({ isOpen, data, walletsConfig, onClose, onSave }) => {
   const [localData, setLocalData] = React.useState(null);

   React.useEffect(() => {
      if (data) setLocalData(JSON.parse(JSON.stringify(data)));
   }, [data]);

   if (!isOpen || !localData) return null;

   return createPortal(
      <div className="fm-modal-overlay" style={{ zIndex: 1150 }}>
         <div className="fm-modal animate-slide-up" style={{ maxWidth: '600px', background: '#fff', borderRadius: '20px', width: '95%', maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div className="fm-modal-header" style={{ padding: '1.25rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
               <h3 style={{ margin: 0, fontSize: '1.20rem', fontWeight: 800, color: '#1e293b' }}>Chỉnh Sửa Hóa Đơn {localData.mahd}</h3>
               <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
            </div>
            <form style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }} onSubmit={(e) => { e.preventDefault(); onSave(localData); }}>
               <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                  <div style={{ gridColumn: '1 / -1' }}>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày lập HĐ</label>
                     <input type="date" value={localData.ngaylap ? localData.ngaylap.split('T')[0] : ''} onChange={e => setLocalData(p => ({ ...p, ngaylap: e.target.value + 'T' + (p.ngaylap?.split('T')[1] || '00:00:00') }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Thời lượng / Tháng</label>
                     <input type="text" value={localData.thoiluong || ''} onChange={e => setLocalData(p => ({ ...p, thoiluong: e.target.value }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} placeholder="VD: Tháng 10/2023" />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Số buổi học</label>
                     <input type="text" value={localData.sobuoihoc || ''} onChange={e => setLocalData(p => ({ ...p, sobuoihoc: e.target.value }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày bắt đầu</label>
                     <input type="date" value={localData.ngaybatdau || ''} onChange={e => setLocalData(p => ({ ...p, ngaybatdau: e.target.value }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ngày kết thúc</label>
                     <input type="date" value={localData.ngayketthuc || ''} onChange={e => setLocalData(p => ({ ...p, ngayketthuc: e.target.value }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
               </div>

               <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem', padding: '1rem', background: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Học phí gốc (đ)</label>
                     <input type="text" value={fCur(localData.hocphi)} onChange={e => {
                        const val = pCur(e.target.value);
                        const old = pCur(localData.hocphi);
                        const diff = val - old;
                        const newTong = pCur(localData.tongcong) + diff;
                        setLocalData(p => ({ ...p, hocphi: val, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Giảm trừ học phí (đ)</label>
                     <input type="text" value={fCur(localData.giamhocphi)} onChange={e => {
                        const val = pCur(e.target.value);
                        const old = pCur(localData.giamhocphi);
                        const diff = val - old;
                        const newTong = pCur(localData.tongcong) - diff;
                        setLocalData(p => ({ ...p, giamhocphi: val, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', color: '#dc2626' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Trừ tiền ăn (đ)</label>
                     <input type="text" value={fCur(localData.trutienan)} onChange={e => {
                        const val = pCur(e.target.value);
                        const old = pCur(localData.trutienan);
                        const diff = val - old;
                        const newTong = pCur(localData.tongcong) - diff;
                        setLocalData(p => ({ ...p, trutienan: val, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Trừ HP nghỉ (đ)</label>
                     <input type="text" value={fCur(localData.tiennghiphep)} onChange={e => {
                        const val = pCur(e.target.value);
                        const old = pCur(localData.tiennghiphep);
                        const diff = val - old;
                        const newTong = pCur(localData.tongcong) - diff;
                        setLocalData(p => ({ ...p, tiennghiphep: val, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                  </div>
               </div>

               <div style={{ marginBottom: '1rem', padding: '1rem', background: '#eff6ff', borderRadius: '12px', border: '1px solid #bfdbfe' }}>
                  <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#1e40af' }}>Tiền ăn</label>
                  {(() => {
                     let ta = { amount: 0, days: 0 };
                     try {
                        ta = typeof localData.tienan === 'string' ? JSON.parse(localData.tienan) : (localData.tienan || { amount: 0, days: 0 });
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
                                 const newTong = pCur(localData.tongcong) + diff;
                                 setLocalData(p => ({ ...p, tienan: newTa, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                              }} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid #bfdbfe' }} />
                           </div>
                           <div>
                              <label style={{ display: 'block', marginBottom: '0.2rem', fontSize: '0.75rem', color: '#1e40af' }}>Số ngày</label>
                              <input type="number" value={ta.days || 0} onChange={e => {
                                 const val = parseInt(e.target.value, 10) || 0;
                                 const newTa = { ...ta, days: val };
                                 setLocalData(p => ({ ...p, tienan: newTa }));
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
                        pts = typeof localData.phuthu === 'string' ? JSON.parse(localData.phuthu) : (Array.isArray(localData.phuthu) ? localData.phuthu : []);
                     } catch (e) { }
                     return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                           {pts.map((pt, i) => (
                              <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                                 <input type="text" value={pt.name} onChange={e => {
                                    const newPts = [...pts];
                                    newPts[i].name = e.target.value;
                                    setLocalData(p => ({ ...p, phuthu: newPts }));
                                 }} style={{ flex: 2, padding: '0.4rem', borderRadius: '6px', border: '1px solid #ddd6fe' }} placeholder="Tên phụ thu" />
                                 <input type="text" value={fCur(pt.amount)} onChange={e => {
                                    const oldPtVal = pts[i].amount || 0;
                                    const newPtVal = pCur(e.target.value);
                                    const diff = newPtVal - oldPtVal;
                                    const newPts = [...pts];
                                    newPts[i].amount = newPtVal;
                                    const newTong = pCur(localData.tongcong) + diff;
                                    setLocalData(p => ({ ...p, phuthu: newPts, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                                 }} style={{ flex: 1, padding: '0.4rem', borderRadius: '6px', border: '1px solid #ddd6fe' }} placeholder="Số tiền" />
                                 <button type="button" onClick={() => {
                                    const deletedVal = pts[i].amount || 0;
                                    const newPts = pts.filter((_, idx) => idx !== i);
                                    const newTong = pCur(localData.tongcong) - deletedVal;
                                    setLocalData(p => ({ ...p, phuthu: newPts, tongcong: newTong, conno: newTong - pCur(p.dadong) }));
                                 }} style={{ background: '#fee2e2', border: 'none', color: '#ef4444', borderRadius: '6px', padding: '0.4rem' }}><X size={14} /></button>
                              </div>
                           ))}
                           <button type="button" onClick={() => {
                              const newPts = [...pts, { name: '', amount: 0 }];
                              setLocalData(p => ({ ...p, phuthu: newPts }));
                           }} style={{ background: '#fff', border: '1px dashed #7c3aed', padding: '0.4rem', borderRadius: '6px', fontSize: '0.8rem', color: '#7c3aed', fontWeight: 600 }}>+ Thêm phụ thu</button>
                        </div>
                     );
                  })()}
               </div>

               <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem', marginBottom: '1rem', padding: '1rem', background: '#fff7ed', borderRadius: '12px', border: '1px solid #ffedd5' }}>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 800, color: '#9a3412' }}>Tổng cộng (đ)</label>
                     <input type="text" value={fCur(localData.tongcong)} onChange={e => {
                        const val = pCur(e.target.value);
                        setLocalData(p => ({ ...p, tongcong: val, conno: val - pCur(p.dadong) }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #9a3412', fontWeight: 900, fontSize: '1.05rem', color: '#9a3412', background: '#fff' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#059669' }}>Đã nộp (đ)</label>
                     <input type="text" value={fCur(localData.dadong)} onChange={e => {
                        const val = pCur(e.target.value);
                        setLocalData(p => ({ ...p, dadong: val, conno: pCur(p.tongcong) - val }));
                     }} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #059669', fontWeight: 700, color: '#059669' }} />
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#dc2626' }}>Còn nợ (đ)</label>
                     <input disabled type="text" value={fCur(localData.conno)} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #fecaca', background: '#fff', fontWeight: 700, color: '#dc2626' }} />
                  </div>
               </div>

               <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Hình thức thanh toán</label>
                     <select value={localData.hinhthuc} onChange={e => setLocalData(p => ({ ...p, hinhthuc: e.target.value }))} style={{ width: '100%', height: '42px', padding: '0 0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }}>
                        {walletsConfig.length > 0 ? walletsConfig.map(w => <option key={w.id} value={w.name}>{w.name}</option>) : <option value="Tiền mặt">Tiền mặt</option>}
                     </select>
                  </div>
                  <div>
                     <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#475569' }}>Ghi chú</label>
                     <textarea value={localData.ghichu} onChange={e => setLocalData(p => ({ ...p, ghichu: e.target.value }))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', resize: 'none' }} rows={2} />
                  </div>
               </div>

               <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', flexShrink: 0 }}>
                  <button type="button" onClick={onClose} style={{ flex: 1, padding: '0.85rem', borderRadius: '12px', background: '#f1f5f9', border: 'none', fontWeight: 700, cursor: 'pointer', color: '#64748b' }}>Hủy bỏ</button>
                  <button type="submit" style={{ flex: 2, padding: '0.85rem', borderRadius: '12px', background: '#3b82f6', color: 'white', border: 'none', fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 15px -3px rgba(59, 130, 246, 0.4)', fontSize: '1.05rem' }}>Lưu Thay Đổi</button>
               </div>
            </form>
         </div>
      </div>,
      document.body
   );
};

const EditBillModal = ({ isOpen, data, walletsConfig, onClose, onSave }) => {
   const [localData, setLocalData] = React.useState(null);

   React.useEffect(() => {
      if (data) setLocalData(JSON.parse(JSON.stringify(data)));
   }, [data]);

   if (!isOpen || !localData) return null;

   return createPortal(
      <div className="fm-modal-overlay">
         <div className="fm-modal-content animate-slide-up" style={{ maxWidth: '540px', width: '95%', maxHeight: '90vh', borderRadius: '20px', overflow: 'hidden', padding: 0, display: 'flex', flexDirection: 'column' }}>
            <div className="fm-modal-header" style={{ padding: '1.25rem 1.5rem', background: '#fff', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
               <h3 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b' }}>Sửa Bill Bán Hàng {localData.mabill}</h3>
               <button type="button" className="tm-btn-icon" onClick={onClose} style={{ color: '#94a3b8' }}><X size={24} /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); onSave(localData); }} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
               <div className="fm-modal-body" style={{ padding: '1.5rem', overflowY: 'auto', background: '#fff', flex: 1 }}>
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem', marginBottom: '1.5rem' }}>
                     <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <span style={{ fontWeight: 700, color: '#334155' }}>Danh sách sản phẩm</span>
                        <span style={{ fontSize: '0.85rem', color: '#94a3b8' }}>{localData.items.length} mục</span>
                     </div>

                     <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        {localData.items.map((item, idx) => (
                           <div key={idx} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px', position: 'relative' }}>
                              <button type="button" onClick={() => {
                                 const newItems = localData.items.filter((_, i) => i !== idx);
                                 const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                 const finalTotal = subtotal - pCur(localData.chietkhau);
                                 setLocalData(p => ({ ...p, items: newItems, tongcong: finalTotal, conno: finalTotal - p.dadong }));
                              }} style={{ position: 'absolute', top: '8px', right: '8px', color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer' }}><X size={16} /></button>

                              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e293b', marginBottom: '10px', paddingRight: '20px' }}>
                                 {item.mahang ? `${item.mahang}|` : ''}{item.tenhang}{item.dvt ? `|${item.dvt}` : ''}
                              </div>

                              <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end' }}>
                                 <div style={{ flex: 1 }}>
                                    <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>SL</label>
                                    <input type="number" value={item.qty} style={{ width: '100%', height: '36px', padding: '0 8px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.9rem' }} onChange={e => {
                                       const val = parseInt(e.target.value, 10) || 0;
                                       const newItems = [...localData.items];
                                       newItems[idx].qty = val;
                                       const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                       const finalTotal = subtotal - pCur(localData.chietkhau);
                                       setLocalData(p => ({ ...p, items: newItems, tongcong: finalTotal, conno: finalTotal - p.dadong }));
                                    }} />
                                 </div>
                                 <div style={{ flex: 1.5 }}>
                                    <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>Đơn giá (đ)</label>
                                    <input type="text" value={fCur(item.giaban)} style={{ width: '100%', height: '36px', padding: '0 8px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.9rem' }} onChange={e => {
                                       const val = pCur(e.target.value);
                                       const newItems = [...localData.items];
                                       newItems[idx].giaban = val;
                                       const subtotal = newItems.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                                       const finalTotal = subtotal - pCur(localData.chietkhau);
                                       setLocalData(p => ({ ...p, items: newItems, tongcong: finalTotal, conno: finalTotal - p.dadong }));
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
                           const newItems = [...localData.items, { mahang: '', tenhang: 'Sản phẩm mới', dvt: 'Cái', qty: 1, giaban: 0 }];
                           setLocalData(p => ({ ...p, items: newItems }));
                        }} style={{ width: '100%', padding: '10px', background: '#fff', border: '1px dashed #e2e8f0', borderRadius: '12px', color: '#3b82f6', fontWeight: 600, cursor: 'pointer' }}>+ Thêm sản phẩm</button>
                     </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', marginBottom: '1.25rem' }}>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Chiết khấu (đ)</label>
                        <input type="text" value={fCur(localData.chietkhau)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem', fontWeight: 600 }} onChange={e => {
                           const val = pCur(e.target.value);
                           const subtotal = localData.items.reduce((acc, it) => acc + (it.qty * it.giaban), 0);
                           const finalTotal = subtotal - val;
                           setLocalData(p => ({ ...p, chietkhau: val, tongcong: finalTotal, conno: finalTotal - p.dadong }));
                        }} />
                     </div>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#16a34a', marginBottom: '0.5rem' }}>Tổng cộng (đ)</label>
                        <input type="text" disabled value={fCur(localData.tongcong)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '1rem', fontWeight: 700, color: '#1e293b' }} />
                     </div>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#3b82f6', marginBottom: '0.5rem' }}>Đã thanh toán (đ)</label>
                        <input type="text" value={fCur(localData.dadong)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', border: '1px solid #3b82f6', fontSize: '1rem', fontWeight: 700, color: '#1e293b' }} onChange={e => {
                           const val = pCur(e.target.value);
                           setLocalData(p => ({ ...p, dadong: val, conno: p.tongcong - val }));
                        }} />
                     </div>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#ef4444', marginBottom: '0.5rem' }}>Còn nợ (đ)</label>
                        <input type="text" disabled value={fCur(localData.conno)} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', background: '#fef2f2', border: '1px solid #fecaca', fontSize: '1rem', fontWeight: 700, color: '#ef4444' }} />
                     </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Hình thức thanh toán</label>
                        <select value={localData.hinhthuc} onChange={e => setLocalData(p => ({ ...p, hinhthuc: e.target.value }))} style={{ width: '100%', height: '44px', padding: '0 12px', borderRadius: '12px', border: '1px solid #e2e8f0', background: '#fff', fontSize: '1rem' }}>
                           {walletsConfig.length > 0 ? walletsConfig.map(w => <option key={w.id} value={w.name}>{w.name}</option>) : <option value="Tiền mặt">Tiền mặt</option>}
                        </select>
                     </div>
                     <div>
                        <label style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>Ghi chú</label>
                        <textarea value={localData.ghichu} onChange={e => setLocalData(p => ({ ...p, ghichu: e.target.value }))} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '1rem', minHeight: '80px', resize: 'none' }} />
                     </div>
                  </div>
               </div>
               <div className="fm-modal-footer" style={{ padding: '1.25rem 1.5rem', background: '#f8fafc', borderTop: '1px solid #f1f5f9', display: 'flex', gap: '1rem', flexShrink: 0 }}>
                  <button type="button" onClick={onClose} style={{ flex: 1, height: '48px', borderRadius: '12px', background: '#fff', border: '1px solid #e2e8f0', color: '#64748b', fontSize: '1rem', fontWeight: 700, cursor: 'pointer' }}>Hủy bỏ</button>
                  <button type="submit" style={{ flex: 1.5, height: '48px', borderRadius: '12px', background: '#3b82f6', border: 'none', color: '#fff', fontSize: '1rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 4px 6px -1px rgba(59, 130, 246, 0.4)' }}>Lưu Thay Đổi</button>
               </div>
            </form>
         </div>
      </div>,
      document.body
   );
};

export default function FinanceManager({ activeSubTab, setActiveSubTab, currentUser }) {

   const { config } = useConfig();
   const walletsConfig = useMemo(() => (config ? [
      { id: 'vi1', name: config.vi1?.name || '', bankId: config.vi1?.bankId || '', accNo: config.vi1?.accNo || '', accName: config.vi1?.accName || '' },
      { id: 'vi2', name: config.vi2?.name || '', bankId: config.vi2?.bankId || '', accNo: config.vi2?.accNo || '', accName: config.vi2?.accName || '' },
      { id: 'vi3', name: config.vi3?.name || '', bankId: config.vi3?.bankId || '', accNo: config.vi3?.accNo || '', accName: config.vi3?.accName || '' },
      { id: 'vi4', name: config.vi4?.name || '', bankId: config.vi4?.bankId || '', accNo: config.vi4?.accNo || '', accName: config.vi4?.accName || '' }
   ].filter(w => w.name.trim() !== '') : []), [config]);

   // getQRUrl is imported from ../utils/qrHelper
   const [data, setData] = useState([]);
   const [loading, setLoading] = useState(false);
   const [searchTerm, setSearchTerm] = useState('');

   const [dateFilter, setDateFilter] = useState('this_month');
   const [customDateRange, setCustomDateRange] = useState({ start: '', end: '' });
   const [activeDateRangeStr, setActiveDateRangeStr] = useState('');
   const [hinhThucFilter, setHinhThucFilter] = useState('');
   const [stats, setStats] = useState({
      phieuChi: 0, chiLuong: 0, nhapKho: 0, thuHocPhi: 0, thuBanHang: 0, thuKhac: 0, doanhThuDuKien: 0, tongThongBao: 0
   });
   const [loaiPhieuFilter, setLoaiPhieuFilter] = useState('all');

   const handleTabClick = (tab, loai) => {
      if (setActiveSubTab) setActiveSubTab(tab);
      if (loai) setLoaiPhieuFilter(loai);
      else setLoaiPhieuFilter('all');
   };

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
   const [downloadingNotice, setDownloadingNotice] = useState(null);
   const [isDownloading, setIsDownloading] = useState(false);
   const [previewImg, setPreviewImg] = useState(null);
   const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: '', message: '', actionType: '', payload: null });
   const [editInvoiceModal, setEditInvoiceModal] = useState({ isOpen: false, data: null, password: '' });
   const [editBillModal, setEditBillModal] = useState({ isOpen: false, data: null, password: '' });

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

      if (init.ngaylap) {
         pChiQ = pChiQ.gte('ngaylap', init.ngaylap);
         pKhoQ = pKhoQ.gte('ngaynhap', init.ngaylap);
         pHdQ = pHdQ.gte('ngaylap', init.ngaylap);
         pBillQ = pBillQ.gte('ngaylap', init.ngaylap);
      }

      const [resChi, resKho, resHd, resBill] = await Promise.all([pChiQ, pKhoQ, pHdQ, pBillQ]);

      let netVi = { vi1: 0, vi2: 0, vi3: 0, vi4: 0 };
      const addFlow = (hinhthuc, amount, isIncome) => {
         let val = isIncome ? amount : -amount;
         if (!hinhthuc) return;
         const matchedVi = walletsConfig.find(w => hinhthuc.toLowerCase() === w.name.toLowerCase() || hinhthuc.toLowerCase().includes(w.name.toLowerCase()));
         if (matchedVi) {
            netVi[matchedVi.id] += val;
         }
      };

      safeParse(resChi.data).forEach(c => addFlow(c.hinhthuc, pCur(c.chiphi), c.loaiphieu === 'Thu'));
      safeParse(resKho.data).forEach(c => addFlow(c.hinhthuc, pCur(c.thanhtien), false));
      safeParse(resHd.data).forEach(c => addFlow(c.hinhthuc, pCur(c.dadong), true));
      safeParse(resBill.data).forEach(c => addFlow(c.hinhthuc, pCur(c.tongcong), true));

      setCurrentBalances({
         vi1: init.vi1 + netVi.vi1,
         vi2: init.vi2 + netVi.vi2,
         vi3: init.vi3 + netVi.vi3,
         vi4: init.vi4 + netVi.vi4
      });
   }, [walletsConfig]);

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
      }, 500);
   };

   const handlePrintHoaDon = async (record) => {
      const hv = hvMap[record.mahv] || {};
      let attendanceStats = null;

      // 1. Phân tích thống kê từ ghi chú nếu có
      if (record.ghichu && record.ghichu.includes('Điểm danh:')) {
         const m = record.ghichu.match(/Có mặt\s*(\d+).*?Phép\s*(\d+).*?KP\s*(\d+)(?:.*?Liên tiếp\s*(\d+))?/i);
         if (m) {
            attendanceStats = {
               daHoc: parseInt(m[1], 10),
               nghiPhep: parseInt(m[2], 10),
               nghiKhongPhep: parseInt(m[3], 10),
               maxConsecutive: m[4] ? parseInt(m[4], 10) : 0,
               tongBuoi: parseInt(m[1], 10) + parseInt(m[2], 10) + parseInt(m[3], 10)
            };
         }
      }

      // 2. Nếu chưa có và là thông báo TB, truy vấn trực tiếp từ tbl_diemdanh
      if (!attendanceStats && record.mahv) {
         try {
            let sDate = '';
            let eDate = '';
            if (record.thoiluong && record.thoiluong.includes('/')) {
               const parts = record.thoiluong.match(/(\d{1,2})\/(\d{4})/);
               if (parts) {
                  const m = parseInt(parts[1], 10);
                  const y = parseInt(parts[2], 10);
                  sDate = new Date(y, m - 1, 1).toISOString().split('T')[0];
                  eDate = new Date(y, m, 0).toISOString().split('T')[0];
               }
            }
            if (!sDate) {
               const baseDate = new Date(record.ngaylap || new Date());
               sDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1).toISOString().split('T')[0];
               eDate = new Date(baseDate.getFullYear(), baseDate.getMonth(), 0).toISOString().split('T')[0];
            }
            const { data: attData } = await supabase.from('tbl_diemdanh')
               .select('ngay, trangthai')
               .eq('mahv', record.mahv)
               .gte('ngay', sDate)
               .lte('ngay', eDate);
            if (attData && attData.length > 0) {
               const normalizeStatus = (st) => (st || '').trim().toLowerCase();
               const uniqueDayRecords = Array.from(new Map(attData.map(r => [r.ngay, r])).values());
               const coMat = uniqueDayRecords.filter(r => normalizeStatus(r.trangthai).includes('có mặt')).length;
               const nghiPhep = uniqueDayRecords.filter(r => {
                  const s = normalizeStatus(r.trangthai);
                  return s.includes('nghỉ phép') && !s.includes('không');
               }).length;
               const nghiKP = uniqueDayRecords.filter(r => normalizeStatus(r.trangthai).includes('không phép')).length;
               attendanceStats = {
                  daHoc: coMat,
                  nghiPhep,
                  nghiKhongPhep: nghiKP,
                  tongBuoi: uniqueDayRecords.length
               };
            }
         } catch (e) {
            console.error('Lỗi lấy dữ liệu điểm danh:', e);
         }
      }

      const enriched = {
         ...record,
         tenhv: hv.tenhv || record.tenhv,
         sdt: hv.sdt || record.sdt,
         nhanvien: nvMap[record.manv] || record.nhanvien || record.manv || '_',
         attendanceStats
      };

      const qrUrl = getQRUrl(enriched, walletsConfig, config?.qr_template);
      if (qrUrl) {
         try {
            enriched.qrBase64 = await fetchImageAsBase64(qrUrl);
         } catch (e) { }
      }
      enriched.qrUrl = qrUrl;

      setPrintHoaDon(enriched);

      setTimeout(() => {
         window.print();
      }, 500);
   };

   const handleDownloadNoticePng = async (record) => {
      setIsDownloading(true);
      try {
         const hv = hvMap[record.mahv] || {};
         let attendanceStats = null;

         if (record.ghichu && record.ghichu.includes('Điểm danh:')) {
            const m = record.ghichu.match(/Có mặt\s*(\d+).*?Phép\s*(\d+).*?KP\s*(\d+)(?:.*?Liên tiếp\s*(\d+))?/i);
            if (m) {
               attendanceStats = {
                  daHoc: parseInt(m[1], 10),
                  nghiPhep: parseInt(m[2], 10),
                  nghiKhongPhep: parseInt(m[3], 10),
                  maxConsecutive: m[4] ? parseInt(m[4], 10) : 0,
                  tongBuoi: parseInt(m[1], 10) + parseInt(m[2], 10) + parseInt(m[3], 10)
               };
            }
         }

         if (!attendanceStats && record.mahv) {
            try {
               let sDate = '';
               let eDate = '';
               if (record.thoiluong && record.thoiluong.includes('/')) {
                  const parts = record.thoiluong.match(/(\d{1,2})\/(\d{4})/);
                  if (parts) {
                     const m = parseInt(parts[1], 10);
                     const y = parseInt(parts[2], 10);
                     sDate = new Date(y, m - 1, 1).toISOString().split('T')[0];
                     eDate = new Date(y, m, 0).toISOString().split('T')[0];
                  }
               }
               if (!sDate) {
                  const baseDate = new Date(record.ngaylap || new Date());
                  sDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1).toISOString().split('T')[0];
                  eDate = new Date(baseDate.getFullYear(), baseDate.getMonth(), 0).toISOString().split('T')[0];
               }
               const { data: attData } = await supabase.from('tbl_diemdanh')
                  .select('ngay, trangthai')
                  .eq('mahv', record.mahv)
                  .gte('ngay', sDate)
                  .lte('ngay', eDate);
               if (attData && attData.length > 0) {
                  const normalizeStatus = (st) => (st || '').trim().toLowerCase();
                  const uniqueDayRecords = Array.from(new Map(attData.map(r => [r.ngay, r])).values());
                  const coMat = uniqueDayRecords.filter(r => normalizeStatus(r.trangthai).includes('có mặt')).length;
                  const nghiPhep = uniqueDayRecords.filter(r => {
                     const s = normalizeStatus(r.trangthai);
                     return s.includes('nghỉ phép') && !s.includes('không');
                  }).length;
                  const nghiKP = uniqueDayRecords.filter(r => normalizeStatus(r.trangthai).includes('không phép')).length;
                  attendanceStats = {
                     daHoc: coMat,
                     nghiPhep,
                     nghiKhongPhep: nghiKP,
                     tongBuoi: uniqueDayRecords.length
                  };
               }
            } catch (e) {
               console.error('Lỗi lấy dữ liệu điểm danh:', e);
            }
         }

         const enriched = {
            ...record,
            tenhv: hv.tenhv || record.tenhv,
            sdt: hv.sdt || record.sdt,
            nhanvien: nvMap[record.manv] || record.nhanvien || record.manv || '_',
            attendanceStats
         };

         const qrUrl = getQRUrl(enriched, walletsConfig, config?.qr_template);
         let qrBase64 = '';
         if (qrUrl) {
            try {
               qrBase64 = await fetchImageAsBase64(qrUrl);
            } catch (e) {
               qrBase64 = '';
            }
         }

         setDownloadingNotice({
            ...enriched,
            qrUrl,
            qrBase64
         });
      } catch (err) {
         console.error('Lỗi chuẩn bị tải thông báo:', err);
         alert('Không thể tạo file ảnh thông báo: ' + err.message);
         setIsDownloading(false);
      }
   };

   useEffect(() => {
      if (downloadingNotice) {
         const processPng = async () => {
            try {
               await new Promise(r => setTimeout(r, 600));
               const node = document.getElementById('fm-download-notice-node');
               if (node) {
                  node.style.position = 'fixed';
                  node.style.top = '0';
                  node.style.left = '0';
                  node.style.zIndex = '9999';
                  node.style.opacity = '1';
                  node.style.visibility = 'visible';

                  const images = node.querySelectorAll('img');
                  await Promise.all(Array.from(images).map(img => {
                     if (img.complete && img.naturalWidth !== 0) return Promise.resolve();
                     return new Promise(res => { img.onload = res; img.onerror = res; setTimeout(res, 4000); });
                  }));
                  await new Promise(r => setTimeout(r, 300));

                  const dataUrl = await toPng(node, {
                     cacheBust: true,
                     includeQueryParams: true,
                     backgroundColor: '#ffffff',
                     pixelRatio: 2
                  });

                  node.style.position = 'fixed';
                  node.style.top = '-9999px';
                  node.style.left = '-9999px';
                  node.style.opacity = '0.01';

                  if (window.innerWidth <= 991) {
                     setPreviewImg(dataUrl);
                  } else {
                     const link = document.createElement('a');
                     link.download = `ThongBao_${downloadingNotice.tenhv || downloadingNotice.mahv}_${downloadingNotice.mahd}.png`;
                     link.href = dataUrl;
                     document.body.appendChild(link);
                     link.click();
                     document.body.removeChild(link);
                  }
               }
            } catch (err) {
               console.error('Lỗi xuất PNG thông báo:', err);
               alert('Lỗi xuất file ảnh PNG: ' + err.message);
            } finally {
               setIsDownloading(false);
               setDownloadingNotice(null);
            }
         };
         processPng();
      }
   }, [downloadingNotice]);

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


   const handleOpenEditInvoice = (invoice) => {
      setEditInvoiceModal({
         isOpen: true,
         data: {
            ...invoice,
            hocphi: pCur(invoice.hocphi),
            giamhocphi: pCur(invoice.giamhocphi),
            trutienan: pCur(invoice.trutienan),
            tiennghiphep: pCur(invoice.tiennghiphep),
            tongcong: pCur(invoice.tongcong),
            dadong: pCur(invoice.dadong),
            conno: pCur(invoice.conno)
         },
         password: ''
      });
   };

   const handleSaveEditInvoice = (updatedData) => {
      setEditInvoiceModal(p => ({ ...p, data: updatedData }));
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận sửa hóa đơn',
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

   const handleSaveEditBill = (updatedData) => {
      setEditBillModal(p => ({ ...p, data: updatedData }));
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận sửa bill',
         message: 'Mọi thay đổi về giá trị bill sẽ ảnh hưởng đến dòng tiền và báo cáo lợi nhuận. Bạn có chắc chắn muốn cập nhật không?',
         actionType: 'EDIT_BILL'
      });
   };

   const handleConfirmCreateInvoice = (r) => {
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận tạo hóa đơn',
         message: `Bạn có chắc chắn muốn tạo hóa đơn học phí từ phiếu thông báo [${r.mahd}] không?`,
         actionType: 'CREATE_INVOICE',
         payload: { notice: r },
         requirePassword: false
      });
   };

   const executeConfirmAction = async (submittedPassword) => {
      setConfirmDialog(prev => ({ ...prev, isOpen: false }));

      if (confirmDialog.actionType === 'DELETE') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (submittedPassword !== auth.user?.password) {
            alert('Mật khẩu không đúng, vui lòng thử lại!');
            return;
         }

         const { idField, idVal, table } = confirmDialog.payload;
         const { error } = await supabase.from(table).update({ daxoa: 'Đã xóa' }).eq(idField, idVal);
         if (error) alert('Lỗi khi xoá: ' + error.message);
         else {
            const detailDesc = `[XÓA] Bảng: ${table} | Mã: ${idVal}`;
            insertLog(detailDesc);
            fetchData();
         }
      } else if (confirmDialog.actionType === 'CREATE_INVOICE') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         const { notice } = confirmDialog.payload;
         const currentUser = auth.user?.username || auth.user?.tennv || 'Hệ thống';
         const manv = auth.user?.manv || '';

         const { data: recentHD } = await supabase.from('tbl_hd').select('mahd').order('mahd', { ascending: false }).limit(1);
         let nextNum = 1;
         if (recentHD && recentHD.length > 0 && recentHD[0].mahd) {
            const numPart = recentHD[0].mahd.replace(/\D/g, '');
            if (!isNaN(parseInt(numPart, 10))) nextNum = parseInt(numPart, 10) + 1;
         }
         const newMaHD = `HD${String(nextNum).padStart(5, '0')}`;
         const localNow = new Date(new Date() - new Date().getTimezoneOffset() * 60000).toISOString();

         const insertPayload = {
            mahd: newMaHD,
            ngaylap: localNow,
            mahv: notice.mahv || null,
            tenlop: notice.tenlop || null,
            ngaybatdau: notice.ngaybatdau || null,
            ngayketthuc: notice.ngayketthuc || null,
            manv: manv,
            hocphi: notice.hocphi || null,
            giamhocphi: notice.giamhocphi || null,
            phuthu: notice.phuthu || null,
            tongcong: notice.tongcong || null,
            dadong: notice.tongcong || null,
            conno: '0',
            hinhthuc: notice.hinhthuc || null,
            ghichu: notice.ghichu || null,
            daxoa: null,
            malop: notice.malop || '',
            thoiluong: notice.thoiluong || '',
            sobuoihoc: notice.sobuoihoc || '0',
            tienan: notice.tienan || '0',
            nocu: notice.nocu || '0',
            tiennghiphep: notice.tiennghiphep || '0',
            trutienan: notice.trutienan || '0',
            dasua: false
         };

         const { error } = await supabase.from('tbl_hd').insert([insertPayload]);

         if (error) {
            alert('Lỗi khi tạo hóa đơn: ' + error.message);
         } else {
            insertLog(`[TẠO HÓA ĐƠN] Từ TB: ${notice.mahd} -> HĐ: ${newMaHD}`);
            await supabase.from('tbl_thongbao').update({ daxoa: 'Đã tạo HĐ' }).eq('mahd', notice.mahd);
            await fetchData();
            setTimeout(() => {
               alert('Tạo hóa đơn thành công!');
            }, 100);
         }
      } else if (confirmDialog.actionType === 'EDIT_BILL') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (submittedPassword !== auth.user?.password) {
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
            fetchData();
            fetchBalances();
         }
      } else if (confirmDialog.actionType === 'CONFIRM_CANDOI') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (submittedPassword !== auth.user?.password) {
            alert('Mật khẩu của bạn không đúng, vui lòng thử lại!');
            return;
         }
         const currentUser = auth.user?.username || auth.user?.tennv || 'Tài khoản ẩn';
         const manv = auth.user?.manv || '';
         const localNow = new Date(new Date() - new Date().getTimezoneOffset() * 60000).toISOString();

         // 1. Insert into tbl_candoidongtien
         const { error: err1 } = await supabase.from('tbl_candoidongtien').insert([{
            noidung: canDoiData.noidung,
            manv: manv,
            vi1: { dauky: initialBalances.vi1, truoc: currentBalances.vi1, sau: pCur(canDoiData.vi1) },
            vi2: { dauky: initialBalances.vi2, truoc: currentBalances.vi2, sau: pCur(canDoiData.vi2) },
            vi3: { dauky: initialBalances.vi3, truoc: currentBalances.vi3, sau: pCur(canDoiData.vi3) },
            vi4: { dauky: initialBalances.vi4, truoc: currentBalances.vi4, sau: pCur(canDoiData.vi4) }
         }]);

         if (err1) {
            alert('Lỗi khi lưu thông tin cân đối: ' + err1.message);
            return;
         }

         // 2. Update existing tbl_tiendauky or Insert if none exists
         let res2;
         if (initialBalances.id) {
            res2 = await supabase.from('tbl_tiendauky').update({
               vi1: canDoiData.vi1.toString(),
               vi2: canDoiData.vi2.toString(),
               vi3: canDoiData.vi3.toString(),
               vi4: canDoiData.vi4.toString(),
               nguoilap: currentUser
            }).eq('id', initialBalances.id);
         } else {
            res2 = await supabase.from('tbl_tiendauky').insert([{
               ngaylap: localNow,
               vi1: canDoiData.vi1.toString(),
               vi2: canDoiData.vi2.toString(),
               vi3: canDoiData.vi3.toString(),
               vi4: canDoiData.vi4.toString(),
               nguoilap: currentUser
            }]);
         }

         if (res2.error) {
            alert('Lỗi khi cập nhật tiền đầu kỳ: ' + res2.error.message);
         } else {
            const detailDesc = `[CÂN ĐỐI QUỸ] Nội dung: ${canDoiData.noidung}`;
            insertLog(detailDesc);
            setCanDoiModal(false);
            fetchBalances();
            alert('Cân đối dòng tiền thành công!');
         }
      } else if (confirmDialog.actionType === 'EDIT_HOADON') {
         const auth = JSON.parse(localStorage.getItem('auth_session') || '{}');
         if (submittedPassword !== auth.user?.password) {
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
            const detailDesc = `[SỬA HÓA ĐƠN] Mã: ${r.mahd} | Tổng: ${fCur(r.tongcong)} | Học sinh: ${hvMap[r.mahv]?.tenhv || '_'}`;
            insertLog(detailDesc);
            setEditInvoiceModal({ isOpen: false, data: null, password: '' });
            fetchData();
            fetchBalances();
            alert("Cập nhật hóa đơn thành công!");
         }
      }
   };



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
   const [hhMap, setHhMap] = useState({});

   useEffect(() => {
      const fetchDicts = async () => {
         const { data: hvs } = await supabase.from('tbl_hv').select('mahv, tenhv, sdtba, sdtme');
         const hVM = {};
         (hvs || []).forEach(h => {
            hVM[h.mahv] = {
               tenhv: h.tenhv,
               sdt: h.sdtba || h.sdtme || ''
            };
         });
         setHvMap(hVM);

         const { data: nvs } = await supabase.from('tbl_nv').select('manv, tennv');
         const nVM = {}; (nvs || []).forEach(n => nVM[n.manv] = n.tennv); setNvMap(nVM);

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
      const localNow = new Date(new Date() - new Date().getTimezoneOffset() * 60000).toISOString();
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
         vi1: initialBalances.vi1.toString(),
         vi2: initialBalances.vi2.toString(),
         vi3: initialBalances.vi3.toString(),
         vi4: initialBalances.vi4.toString(),
         noidung: 'Cân đối dòng tiền định kỳ'
      });
      setCanDoiModal(true);
   };

   const handleSaveCanDoi = (e) => {
      e.preventDefault();
      setConfirmDialog({
         isOpen: true,
         title: 'Xác nhận cân đối dòng tiền',
         message: 'Hành động này sẽ cập nhật số thực tế hiện có trong các ví và tạo mốc đầu kỳ mới. Bạn có chắc chắn không?',
         actionType: 'CONFIRM_CANDOI',
         payload: null
      });
   };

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

      const buildQuery = (table, dateField) => {
         let q = supabase.from(table).select('*');
         if (start) q = q.gte(dateField, start);
         if (end) q = q.lte(dateField, end);
         return q;
      };

      // Lấy toàn bộ bản ghi (không lọc thời gian), tự phân trang vì Supabase giới hạn số dòng mỗi request
      const fetchAllRows = async (table, columns) => {
         const pageSize = 1000;
         const rows = [];
         for (let from = 0; ; from += pageSize) {
            const { data, error } = await supabase
               .from(table)
               .select(columns)
               .order('mahd', { ascending: true })
               .range(from, from + pageSize - 1);
            if (error || !data || data.length === 0) break;
            rows.push(...data);
            if (data.length < pageSize) break;
         }
         return rows;
      };

      const [resChi, resKho, resHd, resBill, tbAllRows, hdAllRows] = await Promise.all([
         buildQuery('tbl_phieuchi', 'ngaylap'),
         buildQuery('tbl_nhapkho', 'ngaynhap'),
         buildQuery('tbl_hd', 'ngaylap'),
         buildQuery('tbl_billhanghoa', 'ngaylap'),
         // Doanh thu dự kiến: không lọc theo thời gian, luôn lấy toàn bộ thông báo
         fetchAllRows('tbl_thongbao', '*'),
         // Toàn bộ hóa đơn (không lọc thời gian) để đối chiếu thông báo đã tạo hóa đơn
         fetchAllRows('tbl_hd', 'mahv, ngaylap, daxoa')
      ]);

      const chiList = resChi.data || [];
      const khoList = resKho.data || [];
      const hdList = resHd.data || [];
      const billList = resBill.data || [];
      let tbList = tbAllRows;
      const hdAllList = hdAllRows.length > 0 ? hdAllRows : hdList;

      // Lọc thông báo: chỉ lấy thông báo mới nhất của 1 học sinh, loại nếu có hóa đơn mới hơn hoặc bằng
      const latestHdMap = {};
      hdAllList.forEach(item => {
         if (isDeleted(item)) return;
         const mahv = item.mahv;
         if (!mahv) return;
         const d = new Date(item.ngaylap).getTime();
         if (!latestHdMap[mahv] || d > latestHdMap[mahv]) latestHdMap[mahv] = d;
      });

      const tbMap = {};
      tbList.forEach(item => {
         const mahv = item.mahv;
         if (!mahv) return;
         if (isDeleted(item)) return;

         const d = new Date(item.ngaylap).getTime();
         if (latestHdMap[mahv] && latestHdMap[mahv] >= d) return;

         if (!tbMap[mahv] || d > tbMap[mahv].time) {
            tbMap[mahv] = { time: d, record: item };
         }
      });
      tbList = Object.values(tbMap).map(x => x.record);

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
      const finalTb = filterByWallet(tbList);

      setStats({
         phieuChi: finalChi.filter(c => !isDeleted(c) && (!c.loaiphieu || c.loaiphieu === 'Chi')).reduce((s, c) => s + pCur(c.chiphi), 0),
         thuKhac: finalChi.filter(c => !isDeleted(c) && c.loaiphieu === 'Thu').reduce((s, c) => s + pCur(c.chiphi), 0),
         nhapKho: finalKho.filter(k => !isDeleted(k)).reduce((s, k) => s + pCur(k.thanhtien), 0),
         thuHocPhi: finalHd.filter(h => !isDeleted(h)).reduce((s, h) => s + pCur(h.dadong), 0),
         thuBanHang: finalBill.filter(b => !isDeleted(b)).reduce((s, b) => s + pCur(b.tongcong), 0),
         tongThongBao: finalTb.filter(t => !isDeleted(t)).reduce((s, t) => s + pCur(t.tongcong), 0)
      });

      let activeDataRaw = [];
      if (activeSubTab === 'phieuchi') activeDataRaw = chiList;
      else if (activeSubTab === 'hoadon') activeDataRaw = hdList;
      else if (activeSubTab === 'phieuthongbao') activeDataRaw = tbList;
      else if (activeSubTab === 'nhapkho') activeDataRaw = khoList;
      else if (activeSubTab === 'billhang' || activeSubTab === 'billhanghoa') activeDataRaw = billList;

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

   const getWorkingDaysInMonth = (record) => {
      let month = null;
      let year = null;

      const period = String(record?.thoiluong || record?.ngaybatdau || '').trim();
      const monthYearMatch = period.match(/(?:^|\D)(\d{1,2})\/(\d{4})(?:\D|$)/);
      if (monthYearMatch) {
         month = parseInt(monthYearMatch[1], 10);
         year = parseInt(monthYearMatch[2], 10);
      }

      if (!month || !year) {
         const date = new Date(record?.ngaylap || record?.ngaybatdau);
         if (!isNaN(date.getTime())) {
            month = date.getMonth() + 1;
            year = date.getFullYear();
         }
      }

      if (!month || !year) return 0;

      let count = 0;
      const daysInMonth = new Date(year, month, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
         const dayOfWeek = new Date(year, month - 1, day).getDay();
         if (dayOfWeek !== 0 && dayOfWeek !== 6) count++;
      }
      return count;
   };

   const handleExportExcel = () => {
      let headers = [];
      let mappedData = [];
      if (activeSubTab === 'phieuchi') {
         headers = ['Mã phiếu', 'Ngày lập', 'Loại', 'Hạng mục', 'Mô tả', 'Số tiền', 'Hình thức', 'Nhân viên'];
         mappedData = data.map(i => [i.maphieuchi, formatDate(i.ngaylap), i.loaiphieu || 'Chi', i.hangmucchi, i.mota, pCur(i.chiphi), i.hinhthuc, nvMap[i.manv] || i.manv || i.nhanvien]);
      } else if (activeSubTab === 'hoadon') {
         headers = ['Mã HĐ', 'Ngày lập', 'Tên học sinh', 'Lớp', 'Người lập', 'Thời lượng', 'Số buổi đi học', 'Hình thức', 'Tổng cộng', 'Đã thu', 'Còn nợ'];
         mappedData = data.map(i => [i.mahd, formatDate(i.ngaylap), hvMap[i.mahv]?.tenhv || i.tenhv || i.mahv, i.tenlop, nvMap[i.manv] || i.nhanvien, i.thoiluong, getWorkingDaysInMonth(i), i.hinhthuc, pCur(i.tongcong), pCur(i.dadong), pCur(i.conno)]);
      } else if (activeSubTab === 'phieuthongbao') {
         headers = ['Mã TB', 'Ngày lập', 'Tên học sinh', 'Lớp', 'Số buổi đi học', 'Tiền ăn - Ăn sáng', 'Tiền ăn - Không ăn sáng', 'Trừ ăn', 'Trừ nghỉ', 'Học phí', 'Giảm học phí', 'Phụ thu', 'Tổng cộng'];
         mappedData = data.map(i => {
            let mealInfo = null;
            if (i.tienan) {
               try { mealInfo = typeof i.tienan === 'string' ? JSON.parse(i.tienan) : i.tienan; } catch (e) { mealInfo = null; }
            }
            const mealName = String(mealInfo?.tierName || '').toLowerCase();
            const mealAmount = pCur(mealInfo?.amount);
            const hasBreakfast = mealName.includes('ăn sáng') && !mealName.includes('không');
            const noBreakfast = mealName.includes('không') && mealName.includes('ăn sáng');
            return [
               i.mahd,
               formatDate(i.ngaylap),
               hvMap[i.mahv]?.tenhv || i.tenhv || i.mahv,
               i.tenlop,
               getWorkingDaysInMonth(i),
               hasBreakfast ? mealAmount : 0,
               noBreakfast ? mealAmount : 0,
               pCur(i.trutienan),
               pCur(i.tiennghiphep),
               pCur(i.hocphi),
               pCur(i.giamhocphi),
               calcTotal(i.phuthu),
               pCur(i.tongcong)
            ];
         });
      } else if (activeSubTab === 'nhapkho') {
         headers = ['Mã nhập', 'Ngày nhập', 'Sản phẩm', 'Nhà cung cấp', 'Nhân viên', 'Hình thức', 'Số lượng', 'Giá nhập', 'Thành tiền'];
         mappedData = data.map(i => [i.manhapkho, formatDate(i.ngaynhap), hhMap[i.mahang] || i.mahang, i.nhacungcap, nvMap[i.manv] || i.manv, i.hinhthuc, i.soluong, pCur(i.gianhap), pCur(i.thanhtien)]);
      } else if (activeSubTab === 'billhang' || activeSubTab === 'billhanghoa') {
         headers = ['Mã Bill', 'Ngày bán', 'Khách hàng', 'Sản phẩm', 'Chiết khấu', 'Tổng thu', 'Lợi nhuận', 'Hình thức', 'Người bán'];
         mappedData = data.map(i => {
            let spSummary = i.hanghoa || '';
            if (spSummary.includes('Tên Hàng')) {
               const parsed = parseNoidung(spSummary);
               spSummary = parsed.rows.map(r => `${r[1]} (x${r[3]})`).join('; ');
            }
            return [i.mabill, formatDate(i.ngaylap), hvMap[i.mahv]?.tenhv || i.tenhv || 'Khách vãng lai', spSummary, pCur(i.chietkhau), pCur(i.tongcong), pCur(i.loinhuan), i.hinhthuc, nvMap[i.manv] || i.nhanvien];
         });
      } else {
         alert('Chưa hỗ trợ xuất cho tab này'); return;
      }

      const ws = XLSX.utils.aoa_to_sheet([headers, ...mappedData]);
      ws['!cols'] = headers.map((header, index) => ({
         wch: Math.max(header.length, ...mappedData.map(row => String(row[index] ?? '').length)) + 2
      }));
      ws['!rows'] = [{ hpt: 28 }, ...mappedData.map(() => ({ hpt: 22 }))];

      headers.forEach((header, index) => {
         const cell = ws[XLSX.utils.encode_cell({ r: 0, c: index })];
         if (cell) {
            cell.s = {
               font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } },
               fill: { fgColor: { rgb: '2563EB' } },
               alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
               border: {
                  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
                  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
                  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
                  right: { style: 'thin', color: { rgb: 'CBD5E1' } }
               }
            };
         }
      });

      mappedData.forEach((row, rowIndex) => {
         row.forEach((value, columnIndex) => {
            const cell = ws[XLSX.utils.encode_cell({ r: rowIndex + 1, c: columnIndex })];
            if (cell) {
               cell.s = {
                  alignment: { vertical: 'center', wrapText: true },
                  border: {
                     top: { style: 'hair', color: { rgb: 'E2E8F0' } },
                     bottom: { style: 'hair', color: { rgb: 'E2E8F0' } },
                     left: { style: 'hair', color: { rgb: 'E2E8F0' } },
                     right: { style: 'hair', color: { rgb: 'E2E8F0' } }
                  }
               };
               if (typeof value === 'number') {
                  cell.z = '#,##0';
                  cell.s.alignment = { horizontal: 'right', vertical: 'center' };
               }
            }
         });
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Du lieu');
      XLSX.writeFile(wb, `DanhSach_${activeSubTab}_${new Date().getTime()}.xlsx`);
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
            if (activeSubTab === 'hoadon' || activeSubTab === 'phieuthongbao') {
               const studentName = (hvMap[item.mahv]?.tenhv || '').toLowerCase();
               if (studentName.includes(lowerQ)) return true;

            } else if (activeSubTab === 'nhapkho') {
               const productName = (hhMap[item.mahang] || '').toLowerCase();
               if (productName.includes(lowerQ)) return true;
            } else if (activeSubTab === 'phieuchi') {
               const operatorName = (nvMap[item.manv] || '').toLowerCase();
               if (operatorName.includes(lowerQ)) return true;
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

      if (activeSubTab === 'phieuchi' && loaiPhieuFilter !== 'all') {
         filteredData = filteredData.filter(item => {
            if (loaiPhieuFilter === 'Thu') return item.loaiphieu === 'Thu';
            return !item.loaiphieu || item.loaiphieu === 'Chi';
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
                              <th onClick={() => requestSort('mahd')} style={{ cursor: 'pointer', userSelect: 'none' }}>Mã HĐ <SortIcon columnKey="mahd" /></th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày lập <SortIcon columnKey="ngaylap" /></th>
                              <th onClick={() => requestSort('mahv')} style={{ cursor: 'pointer', userSelect: 'none' }}>Học sinh <SortIcon columnKey="mahv" /></th>
                              <th>Lớp</th>
                              <th className="text-right">Học phí</th>
                              <th className="text-right">Giảm</th>
                              <th className="text-right">Phụ thu</th>
                              <th className="text-right">Trừ ăn</th>
                              <th className="text-right">Trừ nghỉ</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Cộng <SortIcon columnKey="tongcong" /></th>
                              <th className="text-right" onClick={() => requestSort('dadong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Đã Thu <SortIcon columnKey="dadong" /></th>
                              <th className="text-right">Còn nợ</th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.mahd} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : (r.dasua ? { background: '#fff7ed' } : {})}>
                                    <td className="fm-code font-semibold" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td className="font-semibold text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</td>
                                    <td>{r.tenlop}</td>
                                    <td className="text-right">{fCur(r.hocphi)}</td>
                                    <td className="text-right text-orange-600">-{fCur(r.giamhocphi)}</td>
                                    <td className="text-right text-blue-600">{fCur(calcTotal(r.phuthu))}</td>
                                    <td className="text-right text-red-600">-{fCur(r.trutienan)}</td>
                                    <td className="text-right text-red-600">-{fCur(r.tiennghiphep)}</td>
                                    <td className="text-right font-bold">{fCur(r.tongcong)}</td>
                                    <td className="text-right font-bold text-success">{fCur(r.dadong)}</td>
                                    <td className="text-right font-bold text-danger">{pCur(r.conno) > 0 ? fCur(r.conno) : ''}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <>
                                             <button title="In phiếu" className="btn-blue" onClick={() => handlePrintHoaDon(r)}><Printer size={16} /></button>
                                             <button title="Sửa hóa đơn" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleOpenEditInvoice(r)}><Edit2 size={16} /></button>
                                             <button title="Hủy hóa đơn" onClick={() => handleDelete('mahd', r.mahd, 'tbl_hd')}><Trash2 size={16} /></button>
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
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</span>
                                 <span className="text-muted">{formatDateRaw(r.ngaylap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Học sinh:</span> <strong className="text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Nhân viên:</span> <strong className="text-slate-600">{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</strong></div>
                                 <div className="fm-card-row"><span>Kết thúc:</span> <span>{r.ngayketthuc || '_'}</span></div>
                                 <div className="fm-card-row"><span>Học phí:</span> <strong className="text-slate-700">{fCur(r.hocphi)} ₫</strong></div>
                                 {pCur(r.giamhocphi) > 0 && <div className="fm-card-row"><span>Giảm:</span> <strong className="text-orange-500">-{fCur(r.giamhocphi)} ₫</strong></div>}
                                 {calcTotal(r.phuthu) > 0 && <div className="fm-card-row"><span>Phụ thu:</span> <strong className="text-blue-500">+{fCur(calcTotal(r.phuthu))} ₫</strong></div>}
                                 {pCur(r.trutienan) > 0 && <div className="fm-card-row"><span>Trừ ăn:</span> <strong className="text-red-500">-{fCur(r.trutienan)} ₫</strong></div>}
                                 {pCur(r.tiennghiphep) > 0 && <div className="fm-card-row"><span>Trừ nghỉ:</span> <strong className="text-red-500">-{fCur(r.tiennghiphep)} ₫</strong></div>}
                                 <div className="fm-card-row price-row" style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px dashed #e2e8f0' }}>
                                    <span>Tổng cộng:</span>
                                    <strong className="text-slate-900">{fCur(r.tongcong)} ₫</strong>
                                 </div>
                                 <div className="fm-card-row price-row">
                                    <span>Đã nộp:</span>
                                    <strong className="text-success">{fCur(r.dadong)} ₫</strong>
                                 </div>
                                 {pCur(r.conno) > 0 && (
                                    <div className="fm-card-row"><span>Còn nợ:</span> <strong className="text-danger">{fCur(r.conno)} ₫</strong></div>
                                 )}
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-blue-sm" style={{ background: '#6366f1' }} onClick={() => handlePrintHoaDon(r)}><Printer size={16} /> In</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleOpenEditInvoice(r)}><Edit2 size={14} /> Sửa</button>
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
         case 'phieuthongbao':
            return (
               <>
                  <div className="table-scroll-wrapper">
                     <table className="fm-table">
                        <thead>
                           <tr>
                              <th onClick={() => requestSort('mahd')} style={{ cursor: 'pointer', userSelect: 'none' }}>Mã TB <SortIcon columnKey="mahd" /></th>
                              <th onClick={() => requestSort('ngaylap')} style={{ cursor: 'pointer', userSelect: 'none' }}>Ngày lập <SortIcon columnKey="ngaylap" /></th>
                              <th onClick={() => requestSort('mahv')} style={{ cursor: 'pointer', userSelect: 'none' }}>Học sinh <SortIcon columnKey="mahv" /></th>
                              <th>Lớp</th>
                              <th className="text-right">Học phí</th>
                              <th className="text-right">Giảm</th>
                              <th className="text-right">Phụ thu</th>
                              <th className="text-right">Trừ ăn</th>
                              <th className="text-right">Trừ nghỉ</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Cộng <SortIcon columnKey="tongcong" /></th>
                              <th className="text-center">Hành động</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredData.map(r => {
                              const deleted = isDeleted(r);
                              return (
                                 <tr key={r.mahd} style={deleted ? { opacity: 0.6, background: '#f1f5f9', color: '#64748b' } : (r.dasua ? { background: '#fff7ed' } : {})}>
                                    <td className="fm-code font-semibold" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</td>
                                    <td>{formatDate(r.ngaylap)}</td>
                                    <td className="font-semibold text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</td>
                                    <td>{r.tenlop}</td>
                                    <td className="text-right">{fCur(r.hocphi)}</td>
                                    <td className="text-right text-orange-600">-{fCur(r.giamhocphi)}</td>
                                    <td className="text-right text-blue-600">{fCur(calcTotal(r.phuthu))}</td>
                                    <td className="text-right text-red-600">-{fCur(r.trutienan)}</td>
                                    <td className="text-right text-red-600">-{fCur(r.tiennghiphep)}</td>
                                    <td className="text-right font-bold text-success">{fCur(r.tongcong)}</td>
                                    <td className="fm-actions-td" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                                       {!deleted ? (
                                          <>
                                             <button title="Tải ảnh PNG" className="btn-blue" onClick={() => handleDownloadNoticePng(r)}><DownloadCloud size={16} /></button>
                                             <button title="In thông báo" style={{ background: '#475569', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handlePrintHoaDon(r)}><Printer size={16} /></button>
                                             <button title="Xác nhận tạo hóa đơn" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center' }} onClick={() => handleConfirmCreateInvoice(r)}><CheckCircle2 size={16} /></button>
                                             <button title="Xóa thông báo dự kiến" onClick={() => handleDelete('mahd', r.mahd, 'tbl_thongbao')}><Trash2 size={16} /></button>
                                          </>
                                       ) : (
                                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ef4444' }}>{r.daxoa || 'ĐÃ XÓA'}</span>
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
                                 <span className="fm-card-code" style={deleted ? { color: '#64748b' } : {}}>{r.mahd}</span>
                                 <span className="text-muted">{formatDateRaw(r.ngaylap)}</span>
                              </div>
                              <div className="fm-card-body">
                                 <div className="fm-card-row"><span>Học sinh:</span> <strong className="text-primary">{hvMap[r.mahv]?.tenhv || r.mahv?.tenhv || '_'}</strong></div>
                                 <div className="fm-card-row price-row" style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px dashed #e2e8f0' }}>
                                    <span>Tổng cộng:</span>
                                    <strong className="text-slate-900">{fCur(r.tongcong)} ₫</strong>
                                 </div>
                                 <div className="fm-card-actions">
                                    {!deleted ? (
                                       <>
                                          <button className="btn-blue-sm" style={{ background: '#6366f1' }} onClick={() => handleDownloadNoticePng(r)}><DownloadCloud size={16} /> Tải</button>
                                           <button className="btn-blue-sm" style={{ background: '#475569' }} onClick={() => handlePrintHoaDon(r)}><Printer size={16} /> In</button>
                                          <button className="btn-green-sm" style={{ background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }} onClick={() => handleConfirmCreateInvoice(r)}><CheckCircle2 size={14} /> Tạo HĐ</button>
                                          <button className="btn-danger-sm" onClick={() => handleDelete('mahd', r.mahd, 'tbl_thongbao')}><Trash2 size={16} /> Xóa</button>
                                       </>
                                    ) : (
                                       <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#ef4444', margin: 'auto' }}>{r.daxoa || 'ĐÃ XÓA'}</span>
                                    )}
                                 </div>
                              </div>
                           </div>
                        );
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
                              <th>Danh Mục Sp</th>
                              <th>Chiết Khấu</th>
                              <th className="text-right" onClick={() => requestSort('tongcong')} style={{ cursor: 'pointer', userSelect: 'none' }}>Tổng Thu <SortIcon columnKey="tongcong" /></th>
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
                                    <td className="fm-desc" style={{ maxWidth: '220px' }}>
                                       {r.hanghoa && r.hanghoa.includes('Tên Hàng') ? `${r.hanghoa.split(/\\r\\n|\\n|\\r/).filter(Boolean).length - 1} Loại SP (Bấm in để xem)` : r.hanghoa}
                                    </td>
                                    <td>{fCur(r.chietkhau)}</td>
                                    <td className="text-right font-bold text-success">+{fCur(r.tongcong)}</td>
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
                                 <div className="fm-card-row"><span>Người bán:</span> <strong className="text-slate-600">{nvMap[r.manv] || r.nhanvien || r.manv || '_'}</strong></div>
                                 <div className="fm-card-row">
                                    <span>Hàng hóa:</span>
                                    <span className="text-slate-600">
                                       {(function () {
                                          if (!r.hanghoa) return '0 loại SP';
                                          if (!r.hanghoa.includes('Tên Hàng')) return r.hanghoa;
                                          // Split by real newline and carriage return
                                          const rows = r.hanghoa.split(/\r?\n/).filter(line => line.trim() !== "");
                                          return `${rows.length > 0 ? rows.length - 1 : 0} loại SP`;
                                       })()}
                                    </span>
                                 </div>
                                 <div className="fm-card-row price-row">
                                    <span>Tổng thu:</span>
                                    <strong className="text-success">+{fCur(r.tongcong)} ₫</strong>
                                 </div>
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
               <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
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
                  <div className="fm-hinhthuc-filter">
                     <select value={hinhThucFilter} onChange={e => setHinhThucFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                        <option value="">Tất cả hình thức</option>
                        {walletsConfig.length > 0 ? walletsConfig.map(w => (
                           <option key={w.id} value={w.name}>{w.name}</option>
                        )) : <option value="Tiền mặt">Tiền mặt</option>}
                     </select>
                  </div>
                  {activeSubTab === 'phieuchi' && (
                     <div className="fm-loaiphieu-filter">
                        <select value={loaiPhieuFilter} onChange={e => setLoaiPhieuFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                           <option value="all">Tất cả phiếu</option>
                           <option value="Chi">Phiếu chi</option>
                           <option value="Thu">Phiếu thu khác</option>
                        </select>
                     </div>
                  )}
               </div>
               {dateFilter === 'custom' && (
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
                  <div className="fm-dau-ky-info" style={{ background: 'white', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px rgba(0,0,0,0.02)', flex: 1 }}>
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <span className="text-muted" style={{ fontSize: '0.9rem', fontWeight: 500 }}>
                           Ngày mốc: <strong style={{ color: '#334155' }}>{initialBalances.ngaylap ? formatDateRaw(initialBalances.ngaylap) : 'Chưa thiết lập'}</strong>
                        </span>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                           {!initialBalances.id && (
                              <button className="fm-btn-add-dauky" onClick={() => {
                                 setBalanceData({ vi1: initialBalances.vi1, vi2: initialBalances.vi2, vi3: initialBalances.vi3, vi4: initialBalances.vi4 });
                                 setBalanceModal(true);
                              }}><Plus size={16} /> Thiết lập Đầu Kỳ</button>
                           )}
                           <button className="fm-btn-add-dauky" style={{ background: '#8b5cf6' }} onClick={handleOpenCanDoi}><Activity size={16} /> Cân Đối Dòng Tiền</button>
                           <button className="fm-btn-add-dauky" style={{ background: '#64748b' }} onClick={handleOpenHistory} title="Xem lịch sử biến động quỹ đầu kỳ"><Clock size={16} /> Lịch sử</button>
                        </div>
                     </div>
                  </div>

                  <div className="fm-top-right">
                     {walletsConfig.map(w => (
                        <div className="fm-wallet-card" key={w.id}>
                           <div className="fm-wc-row" style={{ marginBottom: '0.4rem' }}><span>{w.name}:</span> <strong style={{ color: '#0ea5e9', fontSize: '1.15rem' }}>{fCur(initialBalances[w.id])}</strong></div>
                           <div className="fm-wc-row"><span>Hiện tại:</span> <strong style={{ fontSize: '1.15rem', color: '#1e293b' }}>{fCur(currentBalances[w.id])}</strong></div>
                        </div>
                     ))}
                  </div>
               </div>
            )}

            <div className="fm-stats-grid">
               <div className="fm-stat-card" onClick={() => handleTabClick('hoadon')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-hocphi"><GraduationCap size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Thu học phí</span>
                     <span className="fm-stat-value text-success">{fCur(stats.thuHocPhi)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => handleTabClick('phieuchi', 'Chi')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-chi"><TrendingDown size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Phiếu chi</span>
                     <span className="fm-stat-value text-danger">{fCur(stats.phieuChi)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => handleTabClick('nhapkho')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-nhap"><Package size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Nhập kho</span>
                     <span className="fm-stat-value" style={{ color: '#ec4899' }}>{fCur(stats.nhapKho)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => handleTabClick('billhang')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-banhang"><ShoppingCart size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Thu bán hàng</span>
                     <span className="fm-stat-value" style={{ color: '#14b8a6' }}>{fCur(stats.thuBanHang)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => handleTabClick('phieuchi', 'Thu')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon ico-thukhac"><Activity size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Phiếu thu khác</span>
                     <span className="fm-stat-value text-primary">{fCur(stats.thuKhac)}</span>
                  </div>
               </div>
               <div className="fm-stat-card" onClick={() => handleTabClick('phieuthongbao')} style={{ cursor: 'pointer' }}>
                  <div className="fm-stat-icon" style={{ color: '#f59e0b', background: '#fef3c7' }}><Receipt size={24} /></div>
                  <div className="fm-stat-info">
                     <span className="fm-stat-label">Doanh thu dự kiến</span>
                     <span className="fm-stat-value text-warning">{fCur(stats.tongThongBao)}</span>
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

         {/* PRINT TEMPLATE - PHIẾU LƯƠNG */}
         {printLuong && document.body && createPortal(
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
                        <div>GV: <b style={{ fontWeight: 950 }}>{printLuong.manv}</b></div>
                        <div>Ngày in: <span style={{ fontWeight: 600 }}>{new Date().toLocaleDateString("vi-VN")}</span></div>
                     </div>
                  </div>

                  {/* TITLE */}
                  <div style={{ textAlign: "center", fontWeight: "950", fontSize: "24pt", margin: "10px 0", color: '#000', textTransform: 'uppercase', textDecoration: 'underline' }}>
                     PHIẾU LƯƠNG GIÁO VIÊN
                  </div>

                  {/* INFO */}
                  <div style={{ fontSize: "13pt", lineHeight: "1.8" }}>
                     <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <div>Họ và tên: <b>{printLuong.tennv || nvMap[printLuong.manv] || printLuong.manv}</b></div>
                        <div>Kỳ lương: <b>Tháng {printLuong.luongthang || ((new Date(printLuong.ngaylap).getMonth() + 1).toString().padStart(2, '0') + '/' + new Date(printLuong.ngaylap).getFullYear())}</b></div>
                     </div>
                     <div>Chức vụ: <b>Giáo Viên</b></div>

                     {/* BẢNG LƯƠNG */}
                     <div style={{ marginTop: '15px', marginBottom: '15px' }}>
                        {(() => {
                           const dt = parseNoidung(printLuong.noidung);
                           return (
                              <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black', fontSize: '12pt' }}>
                                 <thead>
                                    <tr>
                                       {dt.headers.map((h, i) => (
                                          <th key={i} style={{ border: '1px solid black', padding: '5px', textAlign: i === 0 ? 'left' : 'center' }}>{h}</th>
                                       ))}
                                    </tr>
                                 </thead>
                                 <tbody>
                                    {dt.rows.map((row, rIdx) => (
                                       <tr key={rIdx}>
                                          {row.map((cell, cIdx) => {
                                             const h = dt.headers[cIdx];
                                             const lower = (h || '').toLowerCase();
                                             const isMoney = lower.includes('lương') || lower.includes('tiền') || lower.includes('đơn giá') || lower.includes('tổng');
                                             return (
                                                <td key={cIdx} style={{ border: '1px solid black', padding: '5px', textAlign: isMoney ? 'right' : cIdx === 0 ? 'left' : 'center', fontWeight: lower.includes('thành tiền') ? 'bold' : 'normal' }}>
                                                   {isMoney && cell ? fCur(cell) : cell}
                                                </td>
                                             );
                                          })}
                                       </tr>
                                    ))}
                                 </tbody>
                              </table>
                           );
                        })()}
                     </div>

                     <div style={{ display: "flex", justifyContent: "space-between", margin: '15px 0' }}>
                        <div style={{ fontWeight: "bold" }}>TỔNG THỰC NHẬN: <span style={{ fontSize: '15pt' }}>{fCur(printLuong.tongcong)} ₫</span></div>
                     </div>
                     <div style={{ fontSize: '11pt', borderTop: '1px dashed #ccc', paddingTop: '10px' }}>
                        Ghi chú: {printLuong.ghichu || '........................................................................'}
                     </div>
                  </div>

                  {/* FOOTER */}
                  <div style={{ marginTop: 40, fontSize: "12pt", display: "flex", justifyContent: "space-between" }}>
                     <div>
                        <b>Ngày ..... tháng ..... Năm 20 .....</b> <br /><br />
                        <div style={{ textAlign: "center" }}>
                           Nhân viên lập phiếu <br />
                           (Ký và ghi rõ họ tên)<br /><br /><br /><br />
                        </div>
                     </div>
                     <div style={{ textAlign: "center" }}>
                        <br /><br />
                        Người nhận tiền <br />(Ký và ghi rõ họ tên)<br /><br /><br /><br />
                        <b>{printLuong.tennv || nvMap[printLuong.manv] || printLuong.manv}</b>
                     </div>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* PRINT TEMPLATE - PHIẾU THU HỌC PHÍ */}
         {printHoaDon && document.body && createPortal(
            <div className="print-a5-receipt">
               {[1, 2].map(copyNum => (
                  <div key={copyNum} className="receipt-copy">
                     <div className="p-header">
                        <div style={{ width: '80px' }}>
                           <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '70px', maxHeight: '50px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                        </div>
                        <div style={{ flex: 1, textAlign: 'center' }}>
                           <h3 style={{ fontSize: '14pt' }}>{config?.tencongty || 'Tên Công Ty'}</h3>
                           <p style={{ fontSize: '10pt' }}>ĐC: {config?.diachicongty}</p>
                           <p style={{ fontSize: '10pt' }}>SĐT: {config?.sdtcongty}</p>
                        </div>
                        <div style={{ width: '100px', textAlign: 'right', fontSize: '9pt' }}>
                           <div style={{ fontWeight: 800 }}>Mã HĐ: {printHoaDon.mahd}</div>
                           <div style={{ fontSize: '8pt', opacity: 0.8 }}>{new Date(printHoaDon.ngaylap).toLocaleDateString("vi-VN")}</div>
                        </div>
                     </div>

                     <div className="p-title-area">
                        <h2 style={{ fontSize: '14pt' }}>{printHoaDon.mahd?.startsWith('TB') ? 'PHIẾU THÔNG BÁO HỌC PHÍ' : 'BIÊN LAI THU HỌC PHÍ'}</h2>
                     </div>

                     <div className="p-content">
                        <div className="p-row">
                           <span className="p-label">Họa viên:</span>
                           <span className="p-value" style={{ fontSize: '11pt' }}>{hvMap[printHoaDon.mahv]?.tenhv || printHoaDon.tenhv || '_'}</span>
                           <span className="p-label" style={{ minWidth: '40px' }}>Lớp:</span>
                           <span className="p-value">{printHoaDon.tenlop}</span>
                        </div>
                        <div className="p-row">
                           <span className="p-label">SĐT:</span>
                           <span className="p-value">{hvMap[printHoaDon.mahv]?.sdt || printHoaDon.sdt || ""}</span>
                           <span className="p-label" style={{ minWidth: '60px' }}>Đóng cho:</span>
                           <span className="p-value">{printHoaDon.thoiluong}</span>
                        </div>

                        <div style={{ marginTop: '8px', borderTop: '1px solid #000', paddingTop: '6px' }}>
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
                              const calcNocu = tongV - hocV - taS - ptS + giamV + rM + rT;
                              return (
                                 <div className="p-row">
                                    <span style={{ flex: 1 }}>- Học phí: <b>{fCur(printHoaDon.hocphi)} đ</b></span>
                                    <span style={{ flex: 1, textAlign: 'right' }}>- Nợ cũ: <b>{fCur(calcNocu)} đ</b></span>
                                 </div>
                              );
                           })()}
                           <div className="p-row">
                              <span style={{ flex: 1 }}>- Ưu đãi: <b>{fCur(printHoaDon.giamhocphi)} đ</b></span>
                              {printHoaDon.tienan && (() => {
                                 try {
                                    const ta = typeof printHoaDon.tienan === 'string' ? JSON.parse(printHoaDon.tienan) : printHoaDon.tienan;
                                    if (ta && ta.amount > 0) return <span style={{ flex: 1, textAlign: 'right' }}>- Tiền ăn: <b>{fCur(ta.amount)} đ</b></span>;
                                 } catch (e) { } return null;
                              })()}
                           </div>
                           {printHoaDon.phuthu && (() => {
                              try {
                                 const pts = typeof printHoaDon.phuthu === 'string' ? JSON.parse(printHoaDon.phuthu) : printHoaDon.phuthu;
                                 if (Array.isArray(pts) && pts.length > 0) {
                                    return (
                                       <div style={{ margin: '4px 0', padding: '4px 8px', background: '#f9fafb', borderRadius: '4px', border: '1px solid #eee' }}>
                                          {pts.map((pt, i) => (
                                             <div key={i} className="p-row" style={{ marginBottom: 0 }}>
                                                <span>+ {pt.name || 'Phụ thu'}:</span>
                                                <span style={{ marginLeft: 'auto' }}><b>{fCur(pt.amount)} đ</b></span>
                                             </div>
                                          ))}
                                       </div>
                                    );
                                 }
                              } catch (e) { } return null;
                           })()}
                           {pCur(printHoaDon.tiennghiphep) > 0 && (
                              <div style={{ margin: '2px 0', borderTop: '1px dashed #ddd', paddingTop: '4px' }}>
                                 <div className="p-row" style={{ fontSize: '8.5pt' }}>
                                    <span style={{ marginLeft: 'auto' }}>Trừ HP nghỉ: <b>-{fCur(printHoaDon.tiennghiphep)} đ</b></span>
                                 </div>
                              </div>
                           )}
                        </div>

                        {/* Thống kê điểm danh cho phiếu thông báo học phí - 1 dòng text */}
                        {printHoaDon.attendanceStats && (
                           <div className="p-row" style={{ fontSize: '8.5pt', margin: '3px 0' }}>
                              <span>- Điểm danh: Có mặt <b>{printHoaDon.attendanceStats.daHoc || 0}</b> | Phép <b>{printHoaDon.attendanceStats.nghiPhep || 0}</b> | Không phép <b>{printHoaDon.attendanceStats.nghiKhongPhep || 0}</b>{printHoaDon.attendanceStats.maxConsecutive > 0 ? <> | Nghỉ liên tiếp <b>{printHoaDon.attendanceStats.maxConsecutive}</b></> : ''} (Tổng <b>{printHoaDon.attendanceStats.tongBuoi || (Number(printHoaDon.attendanceStats.daHoc || 0) + Number(printHoaDon.attendanceStats.nghiPhep || 0) + Number(printHoaDon.attendanceStats.nghiKhongPhep || 0))}</b> buổi)</span>
                           </div>
                        )}

                        <div className="p-row" style={{ marginTop: '8px', padding: '5px 8px', border: '2px solid #000', borderRadius: '4px' }}>
                           <span style={{ fontWeight: 900, fontSize: '10pt' }}>TỔNG CỘNG:</span>
                           <span style={{ marginLeft: 'auto', fontWeight: 950, fontSize: '12pt' }}>{fCur(printHoaDon.tongcong)} đ</span>
                        </div>

                        {!printHoaDon.mahd?.startsWith('TB') && (
                           <div className="p-row" style={{ marginTop: '4px' }}>
                              <span style={{ fontWeight: 800 }}>Đã đóng: <span style={{ color: '#059669 !important' }}>{fCur(printHoaDon.dadong)} đ</span></span>
                              <span style={{ marginLeft: 'auto', fontWeight: 800 }}>Còn nợ: <span style={{ color: '#dc2626 !important' }}>{fCur(printHoaDon.conno)} đ</span></span>
                           </div>
                        )}

                        <div className="p-row" style={{ fontSize: '8.5pt' }}>
                           <span>HÌNH THỨC:</span>
                           <span className="p-value">{printHoaDon.hinhthuc}</span>
                        </div>
                        {printHoaDon.ghichu && (
                           <div className="p-row" style={{ fontSize: '8pt', fontStyle: 'italic' }}>
                              <span>Ghi chú: {printHoaDon.ghichu}</span>
                           </div>
                        )}

                        {/* Mã QR Thanh toán VietQR - Chỉ mỗi hình mã QR */}
                        {(() => {
                           const qrSrc = printHoaDon.qrBase64 || printHoaDon.qrUrl || getQRUrl(printHoaDon, walletsConfig, config?.qr_template);
                           if (!qrSrc) return null;
                           return (
                              <div style={{ textAlign: 'center', margin: '6px 0' }}>
                                 <img crossOrigin="anonymous" src={qrSrc} alt="VietQR" style={{ width: '210px', height: '210px', objectFit: 'contain', background: '#fff', borderRadius: '8px', padding: '4px', border: '1px solid #cbd5e1', display: 'inline-block' }} />
                              </div>
                           );
                        })()}
                     </div>

                     <div className="p-signatures">
                        <div className="sig-box">
                           <h4>Người nộp tiền</h4>
                           <p>(Ký, họ tên)</p>
                        </div>
                        <div className="sig-box">
                           <h4>Người lập phiếu</h4>
                           <p>(Ký, họ tên)</p>
                           <div className="sig-name">{printHoaDon.nhanvien}</div>
                        </div>
                     </div>
                  </div>
               ))}
            </div>,
            document.body
         )}


         {/* PRINT TEMPLATE - PHIẾU BILL HÀNG POS */}
         {printBill && document.body && createPortal(
            <div className="print-a5-receipt">
               {[1, 2].map(copyNum => (
                  <div key={copyNum} className="receipt-copy">
                     <div className="p-header">
                        <div style={{ width: '80px' }}>
                           <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '70px', maxHeight: '50px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png" }} />
                        </div>
                        <div style={{ flex: 1, textAlign: 'center' }}>
                           <h3 style={{ fontSize: '14pt' }}>{config?.tencongty || 'Tên Công Ty'}</h3>
                           <p style={{ fontSize: '10pt' }}>ĐC: {config?.diachicongty}</p>
                           <p style={{ fontSize: '10pt' }}>SĐT: {config?.sdtcongty}</p>
                        </div>
                        <div style={{ width: '100px', textAlign: 'right', fontSize: '9pt' }}>
                           <div style={{ fontWeight: 800 }}>Mã Bill: {printBill.mabill}</div>
                           <div style={{ fontSize: '8pt', opacity: 0.8 }}>{new Date(printBill.ngaylap).toLocaleDateString("vi-VN")}</div>
                        </div>
                     </div>

                     <div className="p-title-area">
                        <h2 style={{ fontSize: '15pt' }}>BIÊN LAI BÁN HÀNG</h2>
                     </div>

                     <div className="p-content">
                        <div className="p-row" style={{ marginBottom: '8px' }}>
                           <span className="p-label">Họ tên:</span>
                           <span className="p-value" style={{ fontSize: '11pt' }}>{printBill.tenhv}</span>
                           <span className="p-label" style={{ minWidth: '40px' }}>SĐT:</span>
                           <span className="p-value">{printBill.sdt || ""}</span>
                        </div>

                        <div style={{ flex: 1, overflow: 'hidden' }}>
                           {(() => {
                              const dt = parseNoidung(printBill.hanghoa);
                              return (
                                 <table className="p-luong-table">
                                    <thead>
                                       <tr>
                                          {dt.headers.map((h, i) => {
                                             const lower = (h || '').toLowerCase();
                                             const isMoney = lower.includes('lương') || lower.includes('tiền') || lower.includes('đơn giá') || lower.includes('tổng') || lower.includes('tiền');
                                             const isCenter = lower.includes('số');
                                             return <th key={i} className={isMoney ? 'text-right' : isCenter ? 'text-center' : ''} style={{ fontSize: '8pt' }}>{h}</th>
                                          })}
                                       </tr>
                                    </thead>
                                    <tbody>
                                       {dt.rows.map((row, rIdx) => (
                                          <tr key={rIdx}>
                                             {row.map((cell, cIdx) => {
                                                const h = dt.headers[cIdx];
                                                const lower = (h || '').toLowerCase();
                                                const isMoney = lower.includes('đơn giá') || lower.includes('thành tiền') || lower.includes('giá') || lower.includes('tiền');
                                                const isCenter = lower.includes('số') || lower.includes('dvt');
                                                return (
                                                   <td key={cIdx} className={isMoney ? 'text-right' : isCenter ? 'text-center' : ''} style={{ fontSize: '8.5pt', padding: '3px 5px' }}>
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

                        <div style={{ marginTop: '8px', borderTop: '2px solid #000', paddingTop: '5px' }}>
                           <div className="p-row">
                              <span>CK giảm: <b>{fCur(printBill.chietkhau)} đ</b></span>
                              <span style={{ marginLeft: 'auto' }}>Tổng cộng: <b>{fCur(printBill.tongcong)} đ</b></span>
                           </div>
                           <div className="p-row">
                              <span>Đã đóng: <b style={{ color: '#059669 !important' }}>{fCur(printBill.dadong)} đ</b></span>
                              <span style={{ marginLeft: 'auto' }}>Còn lại: <b style={{ color: '#dc2626 !important' }}>{fCur(printBill.conno)} đ</b></span>
                           </div>
                        </div>

                        {printBill.ghichu && (
                           <div className="p-row" style={{ fontSize: '8pt', fontStyle: 'italic', marginTop: '4px' }}>
                              <span>Ghi chú: {printBill.ghichu}</span>
                           </div>
                        )}
                     </div>

                     <div className="p-signatures">
                        <div className="sig-box">
                           <h4>Người nộp tiền</h4>
                           <p>(Ký, họ tên)</p>
                        </div>
                        <div className="sig-box">
                           <h4>Người lập phiếu</h4>
                           <p>(Ký, họ tên)</p>
                           <div className="sig-name">{printBill.nhanvien}</div>
                        </div>
                     </div>
                  </div>
               ))}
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
                                          const offset = sau - truoc;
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
                                                      const chenhLech = (pCur(diff.dauky) || 0) - sau;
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

         <ConfirmActionModal
            isOpen={confirmDialog.isOpen}
            title={confirmDialog.title}
            message={confirmDialog.message}
            actionType={confirmDialog.actionType}
            onCancel={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
            onConfirm={executeConfirmAction}
            requirePassword={confirmDialog.requirePassword !== false}
         />

         <EditInvoiceModal
            isOpen={editInvoiceModal.isOpen}
            data={editInvoiceModal.data}
            walletsConfig={walletsConfig}
            onClose={() => setEditInvoiceModal({ isOpen: false, data: null, password: '' })}
            onSave={handleSaveEditInvoice}
         />

         <EditBillModal
            isOpen={editBillModal.isOpen}
            data={editBillModal.data}
            walletsConfig={walletsConfig}
            onClose={() => setEditBillModal({ isOpen: false, data: null, password: '' })}
            onSave={handleSaveEditBill}
         />

         {/* HIDDEN TEMPLATE FOR NOTICE PNG DOWNLOAD */}
         {downloadingNotice && document.body && createPortal(
            <div
               id="fm-download-notice-node"
               className="print-a5-receipt"
               style={{
                  position: 'fixed',
                  top: '-9999px',
                  left: '-9999px',
                  width: '148.5mm',
                  height: 'auto',
                  padding: 0,
                  margin: 0,
                  background: '#fff',
                  display: 'flex',
                  opacity: 0.01,
                  overflow: 'hidden',
                  zIndex: -1000
               }}
            >
               <div className="receipt-copy" style={{ borderRight: 'none', height: 'auto', padding: '8mm', boxSizing: 'border-box', width: '100%' }}>
                  <div className="p-header">
                     <div style={{ width: '80px' }}>
                        <img crossOrigin="anonymous" src={config?.logo || "/logo.png"} alt="logo" style={{ maxWidth: '70px', maxHeight: '50px', objectFit: 'contain' }} onError={(e) => { e.target.src = "/logo.png"; }} />
                     </div>
                     <div style={{ flex: 1, textAlign: 'center' }}>
                        <h3 style={{ fontSize: '14pt', margin: 0, textTransform: 'uppercase', fontWeight: 900 }}>{config?.tencongty || 'Tên Công Ty'}</h3>
                        <p style={{ fontSize: '10pt', margin: '2px 0' }}>ĐC: {config?.diachicongty}</p>
                        <p style={{ fontSize: '10pt', margin: '2px 0' }}>SĐT: {config?.sdtcongty}</p>
                     </div>
                     <div style={{ width: '100px', textAlign: 'right', fontSize: '9pt' }}>
                        <div style={{ fontWeight: 800 }}>Mã TB: {downloadingNotice.mahd}</div>
                        <div style={{ fontSize: '8pt', opacity: 0.8 }}>{new Date(downloadingNotice.ngaylap).toLocaleDateString("vi-VN")}</div>
                     </div>
                  </div>

                  <div className="p-title-area">
                     <h2 style={{ fontSize: '14pt' }}>THÔNG BÁO THU HỌC PHÍ</h2>
                  </div>

                  <div className="p-content">
                     <div className="p-row">
                        <span className="p-label">Họ và tên:</span>
                        <span className="p-value" style={{ fontSize: '11pt', fontWeight: 700 }}>{downloadingNotice.tenhv || '_'}</span>
                        <span className="p-label" style={{ minWidth: '40px' }}>Lớp:</span>
                        <span className="p-value">{downloadingNotice.tenlop}</span>
                     </div>
                     <div className="p-row">
                        <span className="p-label">SĐT liên hệ:</span>
                        <span className="p-value">{downloadingNotice.sdt || ""}</span>
                        <span className="p-label" style={{ minWidth: '60px' }}>Đóng cho:</span>
                        <span className="p-value">{downloadingNotice.thoiluong}</span>
                     </div>

                     <div style={{ marginTop: '8px', borderTop: '1px solid #000', paddingTop: '6px' }}>
                        {(() => {
                           const hocV = pCur(downloadingNotice.hocphi);
                           const giamV = pCur(downloadingNotice.giamhocphi);
                           const tongV = pCur(downloadingNotice.tongcong);
                           let ptS = 0;
                           try {
                              const pts = typeof downloadingNotice.phuthu === 'string' ? JSON.parse(downloadingNotice.phuthu) : downloadingNotice.phuthu;
                              if (Array.isArray(pts)) ptS = pts.reduce((s, it) => s + (it.amount || 0), 0);
                           } catch (e) { }
                           let taS = 0;
                           try {
                              const ta = typeof downloadingNotice.tienan === 'string' ? JSON.parse(downloadingNotice.tienan) : downloadingNotice.tienan;
                              if (ta && ta.amount) taS = ta.amount;
                           } catch (e) { }
                           const rM = pCur(downloadingNotice.trutienan);
                           const rT = pCur(downloadingNotice.tiennghiphep);
                           const calcNocu = tongV - hocV - taS - ptS + giamV + rM + rT;
                           return (
                              <div className="p-row">
                                 <span style={{ flex: 1 }}>- Học phí: <b>{fCur(downloadingNotice.hocphi)} đ</b></span>
                                 <span style={{ flex: 1, textAlign: 'right' }}>- Nợ cũ: <b>{fCur(calcNocu)} đ</b></span>
                              </div>
                           );
                        })()}
                        <div className="p-row">
                           <span style={{ flex: 1 }}>- Ưu đãi: <b>{fCur(downloadingNotice.giamhocphi)} đ</b></span>
                           {downloadingNotice.tienan && (() => {
                              try {
                                 const ta = typeof downloadingNotice.tienan === 'string' ? JSON.parse(downloadingNotice.tienan) : downloadingNotice.tienan;
                                 if (ta && ta.amount > 0) return <span style={{ flex: 1, textAlign: 'right' }}>- Tiền ăn: <b>{fCur(ta.amount)} đ</b></span>;
                              } catch (e) { } return null;
                           })()}
                        </div>
                        {downloadingNotice.phuthu && (() => {
                           try {
                              const pts = typeof downloadingNotice.phuthu === 'string' ? JSON.parse(downloadingNotice.phuthu) : downloadingNotice.phuthu;
                              if (Array.isArray(pts) && pts.length > 0) {
                                 return (
                                    <div style={{ margin: '4px 0', padding: '4px 8px', background: '#f9fafb', borderRadius: '4px', border: '1px solid #eee' }}>
                                       {pts.map((pt, i) => (
                                          <div key={i} className="p-row" style={{ marginBottom: 0 }}>
                                             <span>+ {pt.name || 'Phụ thu'}:</span>
                                             <span style={{ marginLeft: 'auto' }}><b>{fCur(pt.amount)} đ</b></span>
                                          </div>
                                       ))}
                                    </div>
                                 );
                              }
                           } catch (e) { } return null;
                        })()}
                        {pCur(downloadingNotice.trutienan) > 0 && (
                           <div style={{ margin: '2px 0', borderTop: '1px dashed #ddd', paddingTop: '4px' }}>
                              <div className="p-row" style={{ fontSize: '8.5pt' }}>
                                 <span style={{ marginLeft: 'auto' }}>Trừ tiền ăn: <b>-{fCur(downloadingNotice.trutienan)} đ</b></span>
                              </div>
                           </div>
                        )}
                        {pCur(downloadingNotice.tiennghiphep) > 0 && (
                           <div style={{ margin: '2px 0', borderTop: '1px dashed #ddd', paddingTop: '4px' }}>
                              <div className="p-row" style={{ fontSize: '8.5pt' }}>
                                 <span style={{ marginLeft: 'auto' }}>Trừ HP nghỉ: <b>-{fCur(downloadingNotice.tiennghiphep)} đ</b></span>
                              </div>
                           </div>
                        )}
                     </div>

                     {/* Thống kê điểm danh */}
                     {downloadingNotice.attendanceStats && (
                        <div className="p-row" style={{ fontSize: '8.5pt', margin: '3px 0' }}>
                           <span>- Điểm danh: Có mặt <b>{downloadingNotice.attendanceStats.daHoc || 0}</b> | Phép <b>{downloadingNotice.attendanceStats.nghiPhep || 0}</b> | Không phép <b>{downloadingNotice.attendanceStats.nghiKhongPhep || 0}</b>{downloadingNotice.attendanceStats.maxConsecutive > 0 ? <> | Nghỉ liên tiếp <b>{downloadingNotice.attendanceStats.maxConsecutive}</b></> : ''} (Tổng <b>{downloadingNotice.attendanceStats.tongBuoi || (Number(downloadingNotice.attendanceStats.daHoc || 0) + Number(downloadingNotice.attendanceStats.nghiPhep || 0) + Number(downloadingNotice.attendanceStats.nghiKhongPhep || 0))}</b> buổi)</span>
                        </div>
                     )}

                     <div className="p-row" style={{ marginTop: '8px', padding: '5px 8px', border: '2px solid #000', borderRadius: '4px' }}>
                        <span style={{ fontWeight: 900, fontSize: '10pt' }}>TỔNG CỘNG:</span>
                        <span style={{ marginLeft: 'auto', fontWeight: 950, fontSize: '12pt' }}>{fCur(downloadingNotice.tongcong)} đ</span>
                     </div>

                     <div className="p-row" style={{ fontSize: '8.5pt', marginTop: '4px' }}>
                        <span>HÌNH THỨC:</span>
                        <span className="p-value">{downloadingNotice.hinhthuc}</span>
                     </div>
                     {downloadingNotice.ghichu && (
                        <div className="p-row" style={{ fontSize: '8pt', fontStyle: 'italic' }}>
                           <span>Ghi chú: {downloadingNotice.ghichu}</span>
                        </div>
                     )}

                     {/* Mã QR Thanh toán VietQR */}
                     {(() => {
                        const qrSrc = downloadingNotice.qrBase64 || downloadingNotice.qrUrl || getQRUrl(downloadingNotice, walletsConfig, config?.qr_template);
                        if (!qrSrc) return null;
                        return (
                           <div style={{ textAlign: 'center', margin: '6px 0' }}>
                              <img crossOrigin="anonymous" src={qrSrc} alt="VietQR" style={{ width: '210px', height: '210px', objectFit: 'contain', background: '#fff', borderRadius: '8px', padding: '4px', border: '1px solid #cbd5e1', display: 'inline-block' }} />
                           </div>
                        );
                     })()}

                     <div style={{ fontSize: '7.5pt', marginTop: '4px', color: '#ef4444', fontWeight: 600, textAlign: 'center' }}>
                        * Quý phụ huynh vui lòng hoàn thành học phí trước ngày 10 hàng tháng. Trân trọng!
                     </div>
                  </div>

                  <div className="p-signatures">
                     <div className="sig-box">
                        <h4>Người nộp tiền</h4>
                        <p>(Ký, họ tên)</p>
                     </div>
                     <div className="sig-box">
                        <h4>Người lập phiếu</h4>
                        <p>(Ký, họ tên)</p>
                        <div className="sig-name">{downloadingNotice.nhanvien}</div>
                     </div>
                  </div>
               </div>
            </div>,
            document.body
         )}

         {/* MODAL PREVIEW DÀNH CHO MOBILE */}
         {previewImg && (
            <div className="fm-modal-overlay" onClick={() => setPreviewImg(null)} style={{ zIndex: 10000, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.75)', padding: '15px' }}>
               <div className="fm-modal-content animate-slide-up" onClick={e => e.stopPropagation()} style={{ padding: '20px', maxWidth: '100%', width: '450px', background: 'white', borderRadius: '16px', position: 'relative', textAlign: 'center' }}>
                  <button onClick={() => setPreviewImg(null)} style={{ position: 'absolute', right: 12, top: 12, border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}><X size={22} /></button>
                  <p style={{ fontWeight: 800, marginBottom: '12px', color: '#0369a1', fontSize: '1rem' }}>
                     NHẤN GIỮ HÌNH ĐỂ LƯU HOẶC CHIA SẺ
                  </p>
                  <img src={previewImg} alt="Preview Thông Báo" style={{ width: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                  <div style={{ marginTop: '16px' }}>
                     <button style={{ width: '100%', height: '44px', background: '#0284c7', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 800, cursor: 'pointer' }} onClick={() => setPreviewImg(null)}>HOÀN TẤT</button>
                  </div>
               </div>
            </div>
         )}

         {/* SPINNER LOADING KHI ĐANG TẠO ẢNH */}
         {isDownloading && (
            <div style={{ zIndex: 10001, position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.85)' }}>
               <div style={{ padding: '20px 40px', background: 'white', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.15)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                  <div style={{ border: '4px solid #e2e8f0', borderTop: '4px solid #0284c7', borderRadius: '50%', width: '36px', height: '36px', animation: 'fm-spin 1s linear infinite' }}></div>
                  <p style={{ fontWeight: 800, color: '#0f172a', margin: 0, fontSize: '1rem' }}>Đang xuất hình ảnh thông báo...</p>
                  <p style={{ color: '#64748b', margin: 0, fontSize: '0.85rem' }}>Đang kết nối mã QR VietQR, vui lòng đợi giây lát</p>
               </div>
               <style>{`@keyframes fm-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
            </div>
         )}

      </div>
   );
}