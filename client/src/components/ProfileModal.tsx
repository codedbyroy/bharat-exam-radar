import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { categories, centers, qualifications, states, type Profile } from '../types'
import { useI18n } from '../i18n'

export function ProfileModal({ profile, close, save }: { profile: Profile; close: ()=>void; save: (p: Profile)=>Promise<void> }) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLFormElement>(null); const closeRef = useRef(close); closeRef.current = close;
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  useEffect(() => { const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null; dialogRef.current?.focus(); const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); } }; document.addEventListener('keydown', handleKeyDown); return () => { document.removeEventListener('keydown', handleKeyDown); previousFocus?.focus(); }; }, []);
  const [p,set] = useState(profile); const [error,setError] = useState(''); const [saving,setSaving] = useState(false);
  const toggle = (field:'preferredCenters'|'targetExams', value:string) => set({...p,[field]:p[field].includes(value)?p[field].filter(x=>x!==value):[...p[field],value]});
  return <div className="modal-backdrop" onClick={close}><form ref={dialogRef} tabIndex={-1} className="profile-modal" role="dialog" aria-modal="true" aria-label={t('profileTitle')} onClick={e=>e.stopPropagation()} onSubmit={async e=>{e.preventDefault();setSaving(true);setError('');try{await save(p);close()}catch{setError(t('profileSaveError'))}finally{setSaving(false)}}}><button type="button" className="close-button" onClick={close} aria-label="Close profile"><X/></button><div className="eyebrow">MADE FOR YOUR JOURNEY</div><h2>{t('profileTitle')}</h2><p className="muted">{t('profileHint')}</p><div className="profile-fields"><label>{t('homeState')}<select value={p.homeState} onChange={e=>set({...p,homeState:e.target.value})}><option value="">Select state / UT</option>{states.map(x=><option key={x}>{x}</option>)}</select></label><label>{t('age')}<input type="number" min="16" max="100" value={p.age} onChange={e=>set({...p,age:e.target.value ? Number(e.target.value) : ''})}/></label><label>{t('qualification')}<select value={p.qualification} onChange={e=>set({...p,qualification:e.target.value})}><option value="">Select qualification</option>{qualifications.map(x=><option key={x}>{x}</option>)}</select></label><label>{t('reservation')}<select value={p.reservation} onChange={e=>set({...p,reservation:e.target.value})}><option value="General">{t('general')}</option><option value="SC">{t('sc')}</option><option value="ST">{t('st')}</option><option value="OBC">{t('obc')}</option><option value="EWS">{t('ews')}</option><option value="Ex-Servicemen">{t('exServicemen')}</option></select></label><div><label>{t('preferredCentres')}</label><div className="chips">{centers.map(x=><button type="button" className={p.preferredCenters.includes(x)?'active':''} onClick={()=>toggle('preferredCenters',x)} key={x}>{x}</button>)}</div></div><div><label>{t('targetExams')}</label><div className="chips">{categories.map(x=><button type="button" className={p.targetExams.includes(x)?'active':''} onClick={()=>toggle('targetExams',x)} key={x}>{x}</button>)}</div></div></div>{error && <p className="error">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={close}>{t('cancel')}</button><button className="primary-button" disabled={saving}>{saving?'Saving...':t('saveProfile')}</button></div></form></div>
}
export default ProfileModal
