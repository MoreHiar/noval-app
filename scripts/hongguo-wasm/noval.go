//go:build js && wasm

// Noval's optional device overrides. Compiled beside the Apache-2.0 openhongguo WASM binding.
package main

import (
 "encoding/base64"
 "encoding/json"
 "syscall/js"
 "time"
 "github.com/beilunyang/openhongguo/internal/protocol"
 "github.com/beilunyang/openhongguo/internal/protocol/sign"
 "github.com/beilunyang/openhongguo/sdk"
 "github.com/beilunyang/openhongguo/sdk/model"
)

func init() {
 js.Global().Set("__novalPlaybackRequest", js.FuncOf(func(_ js.Value, args []js.Value) any {
  var cfg struct { EpisodeID string `json:"episodeId"`; DeviceID string `json:"deviceId"`; UserID string `json:"userId"`; Profile string `json:"profile"`; Legacy bool `json:"legacy"` }
  if err:=json.Unmarshal([]byte(args[0].String()), &cfg);err!=nil {return map[string]any{"error":"设备信息无效"}}
  var p sdk.DeviceProfile
  _=json.Unmarshal([]byte(cfg.Profile),&p)
  d:=model.DefaultDevice
  if p.Device!=nil {d=*p.Device}
  body,err:=protocol.PlaybackV5Body(cfg.EpisodeID)
  if err!=nil {return map[string]any{"error":err.Error()}}
  pairs:=protocol.PlaybackV5Pairs(protocol.SearchIdentity{DeviceID:cfg.DeviceID,InstallID:p.InstallID,CDID:p.CDID,Device:d})
  if cfg.UserID!="" {pairs=append(pairs,[2]string{"uid",cfg.UserID})}
  query,headers,err:=sign.NewPlaybackV5Signer(time.Now().UnixMilli()).Sign(pairs,time.Now().UnixMilli(),body,nil)
  if err!=nil {return map[string]any{"error":err.Error()}}
  path:=protocol.PathPlaybackV5
  if cfg.Legacy {
   body,err=protocol.PlaybackBody(cfg.EpisodeID)
   if err!=nil {return map[string]any{"error":err.Error()}}
   pairs=protocol.DeviceQueryPairs(protocol.SearchIdentity{DeviceID:cfg.DeviceID,InstallID:p.InstallID,CDID:p.CDID,Device:d})
   if cfg.UserID!="" {pairs=append(pairs,[2]string{"uid",cfg.UserID})}
   query,headers=sign.SignPlaybackPOST(protocol.PathPlayback,pairs,time.Now().UnixMilli(),cfg.DeviceID,protocol.VersionName,body,nil)
   path=protocol.PathPlayback
  }
  headers["User-Agent"]=protocol.PlaybackUserAgent(d)
  headers["Accept"]="application/json; charset=utf-8,application/x-protobuf"
  if !cfg.Legacy {headers["Content-Encoding"]="gzip"}
  headers["x-xs-from-web"]="0"
  headers["lc"]="1"
  if p.TTReq!="" {headers["Cookie"]="ttreq="+p.TTReq}
  encoded,_:=json.Marshal(map[string]any{"url":"https://api5-normal-sinfonlinea.fqnovel.com"+path+"?"+query,"method":"POST","headers":headers,"body":base64.StdEncoding.EncodeToString(body)})
  return string(encoded)
 }))
 js.Global().Set("__novalParsePlayback", js.FuncOf(func(_ js.Value,args []js.Value) any {
  pb,err:=protocol.ParsePlayback([]byte(args[0].String()),args[1].String())
  if err!=nil {return map[string]any{"error":err.Error()}}
  out:=map[string]any{"playback":pb}
  if pb.Protected {key,err:=sdk.ContentKey(pb);if err!=nil{return map[string]any{"error":err.Error()}};out["contentKey"]=key}
  encoded,_:=json.Marshal(out);return string(encoded)
 }))
}
