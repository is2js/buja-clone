import {distanceMeters} from '../walking.js';

const prefix = 'buja.opening-guide.room.v1/';
export const roomStatus = {
  unverified: '용도 미확인',
  ledger: '대장 열람 기록',
  review: '변경·추가 확인',
};
const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
  && p[0] >= 124 && p[0] <= 132 && p[1] >= 33 && p[1] <= 39;

export function roomRecord(value) {
  if (!value?.id || !validPoint(value.coordinate) || !Object.hasOwn(roomStatus, value.status)) return null;
  const text = (key, max) => String(value[key] || '').trim().slice(0,max);
  const record = {id:String(value.id), coordinate:[...value.coordinate], label:text('label',100),
    status:value.status, address:text('address',160), unit:text('unit',60), use:text('use',100),
    checkedOn:text('checkedOn',10), note:text('note',800),
    firstClassVerified:value.status==='ledger' && value.firstClassVerified===true};
  if (!record.label) return null;
  if (record.status==='ledger' && (!record.address || !record.unit || !record.use || !record.checkedOn)) return null;
  return record;
}

function sitePrefix(siteId) {return prefix + encodeURIComponent(siteId) + '/';}

export function readRooms(storage, siteId) {
  const start=sitePrefix(siteId), rows=[];
  for (let i=0; i<storage.length; i++) {
    const key=storage.key(i);
    if (!key?.startsWith(start)) continue;
    try {
      const record=roomRecord(JSON.parse(storage.getItem(key)));
      if (record && key===start+record.id) rows.push(record);
    } catch { /* Other saved rooms can still be opened. */ }
  }
  return rows.sort((a,b)=>a.label.localeCompare(b.label,'ko'));
}

export function visitRooms() {
  return {
    rooms:[], draft:null, roomMessage:'', roomStatus,
    init() {
      this.reloadRooms();
      this.$watch('siteId',()=>{this.draft=null;this.roomMessage='';this.reloadRooms();});
    },
    reloadRooms() {
      try {this.rooms=readRooms(window.localStorage,this.siteId);}
      catch {this.rooms=[];this.roomMessage='이 브라우저에서 기기 저장소를 열 수 없습니다.';}
    },
    openForm(record) {
      this.draft={...record,coordinate:[...record.coordinate]};
      this.roomMessage='';
      this.$nextTick(()=>this.$refs.roomName?.focus());
    },
    newRoom(point) {
      if (!validPoint(point)) return;
      this.openForm({id:crypto.randomUUID(),coordinate:point,label:'',address:'',unit:'',status:'unverified',use:'',checkedOn:'',note:''});
    },
    editRoom(id) {
      const saved=this.rooms.find(room=>room.id===id);
      if (saved) this.openForm(saved);
    },
    roomCaption(room) {
      const outside=distanceMeters(this.site.coordinate,room.coordinate)>this.radius;
      return [room.unit,room.firstClassVerified?'내 대장 확인 · 제1종':roomStatus[room.status],outside?'현재 반경 밖':''].filter(Boolean).join(' · ');
    },
    saveRoom() {
      const record=roomRecord(this.draft);
      if (!record) {this.roomMessage='호실 이름을 입력하고, 대장을 열람했다면 주소·층호·대장상 용도·열람일을 확인하세요.';return;}
      try {window.localStorage.setItem(sitePrefix(this.siteId)+record.id,JSON.stringify(record));}
      catch {this.roomMessage='기기에 저장되지 않았습니다. 주소·층호와 메모를 따로 보관하세요.';return;}
      this.draft=null;this.reloadRooms();this.roomMessage=record.label+' 기록을 저장했습니다.';
    },
    removeRoom() {
      try {window.localStorage.removeItem(sitePrefix(this.siteId)+this.draft.id);}
      catch {this.roomMessage='기기 저장소에서 지우지 못했습니다.';return;}
      this.draft=null;this.reloadRooms();this.roomMessage='이 호실 기록을 삭제했습니다.';
    },
  };
}
