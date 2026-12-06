class KejianCapture extends AudioWorkletProcessor {
 constructor(){super();this.buffer=new Float32Array(2048);this.position=0}
 process(inputs){
  const channel=inputs[0]?.[0];
  if(channel){
   let offset=0;
   while(offset<channel.length){
    const count=Math.min(this.buffer.length-this.position,channel.length-offset);
    this.buffer.set(channel.subarray(offset,offset+count),this.position);this.position+=count;offset+=count;
    if(this.position===this.buffer.length){this.port.postMessage(this.buffer,[this.buffer.buffer]);this.buffer=new Float32Array(2048);this.position=0}
   }
  }
  return true;
 }
}
registerProcessor('kejian-capture',KejianCapture);
