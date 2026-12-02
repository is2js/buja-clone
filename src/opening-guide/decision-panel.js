const tabs = [
  {id:'overview', label:'입지 판단'},
  {id:'scores', label:'점수 근거'},
  {id:'preparation', label:'개원 준비'},
];

export function decisionPanel(candidateKey = 'siteId') {
  let closeTimer;
  let watching = false;
  let skipFocus = false;
  const cancelClose = () => clearTimeout(closeTimer);
  let reposition;
  return {
    tabs, tab:'overview', opened:false, pinned:false, position:{},
    init(){
      reposition = () => { if(this.opened) this.place(); };
      this.$watch(candidateKey, () => { if (this.opened) this.dismiss(); });
    },
    destroy(){
      cancelClose();
      this.unwatchViewport();
    },
    place(){
      const anchor = this.$refs.decisionTrigger.getBoundingClientRect();
      const gap = 4, margin = 10;
      const width = Math.min(612, document.documentElement.clientWidth - margin*2);
      const screenHeight = document.documentElement.clientHeight;
      if(this.opened && (anchor.bottom < 0 || anchor.top > screenHeight)){this.dismiss();return;}
      const below = Math.max(0,screenHeight - anchor.bottom - gap - margin);
      const above = Math.max(0,anchor.top - gap - margin);
      const downward = below >= 300 || below >= above;
      const room = downward ? below : above;
      const left = Math.max(margin,Math.min(anchor.left,document.documentElement.clientWidth - width - margin));
      if(room < 240){
        this.position={left:left+'px',width:width+'px',top:margin+'px',bottom:'auto',maxHeight:(screenHeight - 2*margin)+'px'};
        return;
      }
      this.position = {
        left:left+'px', width:width+'px', maxHeight:Math.min(610,room)+'px',
        top:downward?Math.max(margin,anchor.bottom + gap)+'px':'auto',
        bottom:downward?'auto':Math.max(margin,screenHeight - anchor.top + gap)+'px',
      };
    },
    show(){
      cancelClose();
      if(this.opened) return;
      this.tab='overview';
      this.place();
      this.opened=true;
      if(!watching){
        window.addEventListener('resize',reposition);
        window.addEventListener('scroll',reposition,{passive:true});
        watching=true;
      }
    },
    unwatchViewport(){
      if(!watching) return;
      window.removeEventListener('resize',reposition);
      window.removeEventListener('scroll',reposition);
      watching=false;
    },
    enter(event){if(event.pointerType==='mouse') this.show();},
    focusTrigger(){if(!skipFocus) this.show();},
    leave(event){
      if(event.pointerType!=='mouse' || this.pinned) return;
      cancelClose();
      closeTimer=setTimeout(()=>{
        const panel=this.$refs.decisionPopup;
        if(!this.pinned && !panel?.matches(':hover') && !panel?.contains(document.activeElement))this.dismiss();
      },220);
    },
    stay(){cancelClose();},
    togglePin(){
      if(this.pinned){this.dismiss();return;}
      this.show();
      this.pinned=true;
    },
    blur(event){
      if(event.relatedTarget && !this.$refs.decisionWrap.contains(event.relatedTarget))this.dismiss();
    },
    dismiss(restore=false){
      if(!this.opened) return;
      cancelClose();
      this.opened=false;
      this.pinned=false;
      this.unwatchViewport();
      if(restore){
        skipFocus=true;
        this.$refs.decisionTrigger.focus({preventScroll:true});
        skipFocus=false;
      }
    },
    useTab(id){
      if(id===this.tab) return;
      this.tab=id;
      this.$nextTick(()=>{ if(this.$refs.panelBody)this.$refs.panelBody.scrollTop=0; });
    },
    moveTab(event){
      const index=tabs.findIndex(t=>t.id===this.tab);
      const keys={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1};
      if(!(event.key in keys)) return;
      event.preventDefault();
      const id=tabs[keys[event.key]].id;
      this.useTab(id);
      this.$refs.decisionPopup.querySelector('#decision-tab-'+id).focus();
    },
  };
}
