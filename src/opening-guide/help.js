import Alpine from 'alpinejs';
import {helpTopics} from './help-topics.js';
import {libraryLinks} from './help-links.js';
import scoreImage from './help-images/score.webp';
import mapImage from './help-images/map.webp';
import './help.css';

const examples = {
  ranking: {
    src:scoreImage, width:860, height:927,
    alt:'미금역 점수표에 의료기관, 아파트 세대수, 등록 업소, 역 승하차의 원자료와 배점이 표시된 화면.',
    caption:'역 승하차 항목에서 일평균 이용 건수와 집계 노선을 확인하세요. 반경을 바꾸면 주변 의료기관·아파트·업소 집계가 달라집니다.',
  },
  map: {
    src:mapImage, width:826, height:585,
    alt:'광교역 주변 2D 임장지도. 상가 표식과 의료기관 표식이 같은 반경 안에 표시됩니다.',
    caption:'광교역 예시 · 가게 모양은 업소 묶음, ‘한’은 한의원, ‘의’는 의원입니다.',
  },
};

function requestedTopic() {
  const id = new URLSearchParams(location.search).get('guide');
  return helpTopics.find(topic=>topic.id===id) || helpTopics[0];
}

Alpine.data('helpLibrary',()=>{
  let restore;
  return {
    topics:helpTopics,
    index:helpTopics.indexOf(requestedTopic()),
    ...libraryLinks(location.search),
    get current(){return this.topics[this.index];},
    get previous(){return this.topics[this.index-1];},
    get next(){return this.topics[this.index+1];},
    get example(){return examples[this.current.id] || null;},
    init(){
      this.updateTitle();
      restore=()=>{
        this.index=helpTopics.indexOf(requestedTopic());
        this.updateTitle();
      };
      window.addEventListener('popstate',restore);
    },
    destroy(){window.removeEventListener('popstate',restore);},
    updateTitle(){document.title=this.current.title+' · 임장 사용 가이드';},
    tokens(text) {
      return text.split(/(`[^`]+`)/g).filter(Boolean).map(part=>{
        const control=part.startsWith('`');
        return {text:control ? part.slice(1,-1) : part,control};
      });
    },
    navigate(event,id) {
      if(event.defaultPrevented || event.button!==0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      this.go(id);
    },
    go(id){
      const index=helpTopics.findIndex(topic=>topic.id===id);
      if(index<0) return;
      if(index!==this.index) history.pushState(null,'',this.topicHref(id));
      this.index=index;
      this.updateTitle();
      this.$nextTick(()=>{
        const heading=this.$refs.readerTitle;
        heading.focus({preventScroll:true});
        if(heading.getBoundingClientRect().top<0 || heading.getBoundingClientRect().bottom>innerHeight) {
          document.getElementById('help-reader').scrollIntoView({block:'start'});
        }
      });
    },
  };
});
Alpine.start();
