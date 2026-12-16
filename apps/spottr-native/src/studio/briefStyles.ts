import { StyleSheet } from "react-native";

const muted = "#b1b1bd", pink = "#ff6587", line = "#2b2b32";

export const brief=StyleSheet.create({
  stack:{gap:16,minWidth:0}, columns:{flexDirection:"row",gap:18,alignItems:"flex-start"},
  row:{flexDirection:"row",alignItems:"center",gap:8}, split:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,minHeight:36},
  title:{color:"white",fontSize:32,lineHeight:39,fontWeight:"700",letterSpacing:-1.3},
  h2:{color:"white",fontSize:18,fontWeight:"700",letterSpacing:-.65},
  text:{color:"#fafafa",fontSize:14,fontWeight:"600",letterSpacing:-.35},sub:{color:muted,fontSize:13,lineHeight:18},
  link:{fontSize:13,fontWeight:"600",color:pink},number:{fontSize:32,fontWeight:"700",color:"white",letterSpacing:-1.1},
  panel:{minWidth:0,padding:20,borderRadius:17,borderColor:line,borderWidth:1,backgroundColor:"#141418"},
  pill:{minHeight:46,justifyContent:"center",alignItems:"center",flexDirection:"row",paddingHorizontal:16,gap:8,borderRadius:24,backgroundColor:"#24242b"},
  badge:{paddingVertical:5,paddingHorizontal:10,borderRadius:20,backgroundColor:"#28282f"},
  avatar:{height:36,width:36,borderRadius:18,alignItems:"center",justifyContent:"center",borderWidth:2,borderColor:"#141418",backgroundColor:"#223343"},
  track:{backgroundColor:"#323239",height:5,borderRadius:3,overflow:"hidden"},
  line:{flexDirection:"row",alignItems:"center",minHeight:65,gap:11,paddingVertical:10},
  border:{borderTopColor:line,borderTopWidth:1},icon:{width:40,height:40,borderRadius:12,backgroundColor:"#321a25",alignItems:"center",justifyContent:"center"},
  tabs:{flexDirection:"row",gap:18,borderBottomWidth:1,borderBottomColor:line},
  tab:{minHeight:44,justifyContent:"center",borderBottomColor:"transparent",borderBottomWidth:2},
});
