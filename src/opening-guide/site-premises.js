import {loadBrokers} from './brokers.js';
import {loadSurveyBuildings} from './survey-buildings.js';

const initialCount=3, moreCount=12;
const matches=(row,query)=>!query || [row.name,row.address].some(value=>value?.includes(query));
function visibleRows(rows,limit,selected) {
  const page=rows.slice(0,limit);
  if(!selected || page.some(row=>row.id===selected))return page;
  const picked=rows.find(row=>row.id===selected);
  return picked?[picked,...page]:page;
}

export function sitePremises() {
  return {
    areaKey:'', activePane:'buildings', buildings:[], offices:[], buildingState:'loading', officeState:'loading',
    buildingSource:'', buildingDate:'', officeQuery:'', buildingQuery:'', phoneOnly:false,
    officeLimit:initialCount, buildingLimit:initialCount, selectedOffice:'', selectedBuilding:'',
    init(){
      this.loadArea();
      this.$watch('siteId',()=>this.loadArea());
      this.$watch('radius',()=>this.loadArea());
    },
    loadArea(force=false){
      const site=this.site, radius=this.radius, key=site.id+'/'+radius;
      if(this.areaKey===key && !force)return;
      this.areaKey=key;
      this.buildings=[]; this.offices=[]; this.selectedOffice=''; this.selectedBuilding='';
      this.officeLimit=this.buildingLimit=initialCount;
      this.officeQuery=this.buildingQuery=''; this.phoneOnly=false;
      this.buildingSource=this.buildingDate='';
      this.buildingState=this.officeState='loading';
      loadBrokers(site.id,radius).then(rows=>{
        if(this.areaKey!==key)return;
        this.offices=rows;
        this.phoneOnly=rows.some(row=>row.phone) && rows.some(row=>!row.phone);
        this.officeState='ready';
      }).catch(()=>{if(this.areaKey===key)this.officeState='error';});
      loadSurveyBuildings(site,radius).then(data=>{
        if(this.areaKey!==key)return;
        this.buildings=data.items; this.buildingSource=data.sourceUrl; this.buildingDate=data.asOf;
        this.buildingState='ready';
      }).catch(()=>{if(this.areaKey===key)this.buildingState='error';});
    },
    get reachable(){return this.offices.filter(row=>row.phone).length;},
    openOffices(){
      this.activePane='offices';
      document.getElementById('site-premises').open=true;
      this.$nextTick(()=>{
        const heading=document.getElementById('premises-offices');
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'center'});
      });
    },
    get officeMatches(){
      const query=this.officeQuery.trim();
      return this.offices.filter(row=>(!this.phoneOnly || row.phone) && matches(row,query));
    },
    get buildingMatches(){
      const query=this.buildingQuery.trim();
      return this.buildings.filter(row=>matches(row,query));
    },
    get visibleOffices(){return visibleRows(this.officeMatches,this.officeLimit,this.selectedOffice);},
    get visibleBuildings(){return visibleRows(this.buildingMatches,this.buildingLimit,this.selectedBuilding);},
    moreOffices(){this.officeLimit+=moreCount;}, moreBuildings(){this.buildingLimit+=moreCount;},
    reflectSelection(kind,detail){
      if(!detail || (detail.siteId && detail.siteId!==this.siteId) || (detail.radius && detail.radius!==this.radius))return;
      if(kind==='broker'){
        this.selectedOffice=detail.id||'';
        if(detail.id){this.activePane='offices';this.officeQuery='';if(!this.offices.find(row=>row.id===detail.id)?.phone)this.phoneOnly=false;}
      }else{
        this.selectedBuilding=detail.id||'';
        if(detail.id){this.activePane='buildings';this.buildingQuery='';}
      }
    },
    showOnMap(kind,id){
      const map=document.getElementById('survey-map');
      if(kind==='broker')map.focusBroker(id);
      else map.focusBuildingUse(id);
    },
  };
}
