// Capture only. Nothing leaves the device until the app has isolated a speech segment.
class Capture extends AudioWorkletProcessor {
  constructor(){
    super();
    this.size=Math.round(sampleRate*.032);
    this.buf=new Float32Array(this.size);
    this.pos=0;
    this.blocked=true;
    this.generation=0;
    this.port.onmessage=({data})=>{
      this.blocked=data.blocked;
      this.generation=data.generation;
      this.pos=0;
    };
  }
  process(inputs){
    if(this.blocked)return true;
    const samples=inputs[0][0];
    if(samples)for(let x of samples){
      this.buf[this.pos++]=x;
      if(this.pos===this.size){
        const frame=new Int16Array(512);
        for(let i=0;i<512;i++){
          let sum=0,count=0;
          for(let j=Math.floor(i*this.size/512);j<Math.floor((i+1)*this.size/512);j++){
            sum+=this.buf[j];count++;
          }
          frame[i]=32767*Math.max(-1,Math.min(1,sum/Math.max(count,1)));
        }
        this.port.postMessage({generation:this.generation,frame},[frame.buffer]);
        this.pos=0;
      }
    }
    return true;
  }
}
registerProcessor('along-capture',Capture);
