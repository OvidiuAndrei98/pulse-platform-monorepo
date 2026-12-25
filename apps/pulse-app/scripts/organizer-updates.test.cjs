const assert = require("node:assert/strict");
const { test } = require("node:test");
const { hooks, modules, deferred, settle, find } = require("./helpers/qaHarness.cjs");

const update = id => ({ id, eventId: "event", imageUrl: "/" + id + ".webp", expiresAt:"2099-10-06T20:00:00Z" });
async function manager() {
  const hook = hooks(), saved = deferred();
  const state = { updates:[update("existing")],creates:0,uploads:0,busy:false };
  const user = {
    properties: { id: "organizer" },
    uploadOrganizerUpdateImage: async () => { state.uploads++; if(state.uploadFails) throw new Error("upload failed"); return { url: "/new.webp" }; },
    createEventUpdate: async () => { state.creates++; return saved.promise; },
    deleteEventUpdate: async (_, id) => { state.updates=state.updates.filter(item=>item.id!==id); },
  };
  const { StudioUpdates } = modules({
    react:hook.react, "next/link":{default:"a"},
    "@/components/ui/ModalFrame":{ModalFrame:"dialog", ModalHeader:"header"},
    "@/components/ui/RequestFeedback":{},
    "react-i18next":{ useTranslation:()=>({ t:key=>key, i18n:{ language:"en" } }) },
    "./StudioWorkspace":{ useStudio:()=>({user}) },
    "./EventTool":{ EventTool:"section" },
    "@/features/events/dateFormat":{formatEventDateShort:()=>"",formatEventTime:()=>""},
    "@packages/api-client/client":{ApiClient:{instance:{get:async()=>state.updates}}},
  },{AbortController,setInterval:()=>1,clearInterval:()=>{},URL:{createObjectURL:()=>"/preview.webp",revokeObjectURL:()=>{}},
    document:{addEventListener:()=>{},removeEventListener:()=>{}}}).load("features/studio/StudioPublishing");
  const render = () => hook.render(() => StudioUpdates({
    event:{id:"event",status:"published",endTime:"2099-10-06T22:00:00Z"}, readOnly:false,busy:state.busy,setBusy:v=>{state.busy=v;},
  }));
  const publish = () => render().props.footer.props.onClick;
  const images = () => {
    const result=[];
    function visit(n) {
      if (!n || typeof n!=="object") return;
      if (n.props?.image) result.push(n.props.image);
      [n.props?.children].flat(Infinity).forEach(visit);
    }
    visit(render());return result;
  };
  const refresh = async()=>{render();await settle();render();};
  await refresh();
  async function compose() {
    await publish()();
    find(render(),n=>n.type==="input"&&n.props.type==="file").props.onChange({currentTarget:{
      files:[{name:"new.webp",type:"image/webp",size:100}],value:""
    }});
    render();
  }
  return {state,saved,render,refresh,publish,images,compose};
}

test("refresh while publishing shows the created update once",async()=>{
  const view=await manager();
  await view.compose();
  const pending=view.publish()();
  await settle();
  view.state.updates=[update("new"),update("existing")];
  view.saved.resolve(update("new"));
  await pending;
  await view.refresh();
  assert.deepEqual(view.images(),["/new.webp","/existing.webp"]);
  assert.equal(view.state.creates,1);
});

test("rapid taps run once and a retry after reconciliation reuses the uploaded photo",async()=>{
  const view=await manager();
  await view.compose();
  const publish=view.publish(), first=publish(), second=publish();
  await settle();
  assert.equal(view.state.uploads,1);
  assert.equal(view.state.creates,1);
  view.saved.reject(new Error("offline"));
  await Promise.all([first,second]);
  await view.refresh();
  assert.equal(find(view.render(),n=>n.props?.role==="alert").props.children,"publishFailed");
  await view.publish()();
  assert.equal(view.state.uploads,1);
  assert.equal(view.state.creates,2);
  assert.deepEqual(view.state.updates.map(item=>item.id),["existing"]);
});

test("deleting an update requires confirmation and uses the refreshed list",async()=>{
  const view=await manager();
  find(view.render(),n=>n.type==="button"&&n.props.children?.includes("delete")).props.onClick();
  const dialog=find(view.render(),n=>n.type==="dialog");
  assert.deepEqual(view.images(),["/existing.webp"]);
  await find(dialog,n=>n.type==="button"&&n.props.children==="delete").props.onClick();
  await view.refresh();
  assert.deepEqual(view.images(),[]);
});

test("retrying a failed image upload requires a separate publish tap",async()=>{
  const view=await manager();
  await view.compose();
  view.state.uploadFails=true;
  await view.publish()();
  await view.refresh();
  assert.equal(view.state.creates,0);
  view.state.uploadFails=false;
  await view.publish()();
  await view.refresh();
  assert.equal(view.state.uploads,2);
  assert.equal(view.state.creates,0);
  view.saved.resolve(update("new"));
  await view.publish()();
  assert.equal(view.state.creates,1);
  assert.equal(view.state.uploads,2);
});

test("a lost response after a successful post reconciles without a second create",async()=>{
  const view=await manager();
  await view.compose();
  const post=view.publish()();
  await settle();
  view.state.updates=[update("new"),update("existing")];
  view.saved.reject(new Error("network"));
  await post;
  await view.refresh();
  assert.deepEqual(view.images(),["/new.webp","/existing.webp"]);
  assert.equal(view.state.creates,1);
});
