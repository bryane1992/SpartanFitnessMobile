import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { addDays, localDay, prettyDay, weekday } from '../core/planDates';

export default function PlanStartPicker({value,onChange,trainingDays,editing=false}) {
  const [open,setOpen]=useState(false);
  const today=localDay();
  const tomorrow=addDays(today,1);
  const date=value || today;
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>{editing?'Apply changes from':'First workout'}</Text>
      <Text style={styles.date}>{prettyDay(date)}</Text>
      <View style={styles.row}>
        {['Today','Tomorrow','Pick date'].map((label,i)=>{
          const selected=i===0 ? date===today : i===1 ? date===tomorrow : date>tomorrow;
          return <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{selected}}
            onPress={()=>{
              if(i===2) setOpen(!open);
              else {setOpen(false);onChange(i===0?null:tomorrow);}
            }} style={[styles.button,selected && styles.selected]}>
            <Text style={styles.label}>{label}</Text>
          </TouchableOpacity>;
        })}
      </View>
      {open && <DateTimePicker mode="date" display={Platform.OS==='ios'?'inline':'default'}
        value={new Date(date+'T12:00:00')} minimumDate={new Date(today+'T00:00:00')}
        themeVariant="dark" accentColor="#FF5146" onDismiss={()=>setOpen(false)}
        onValueChange={(_,next)=>{
          setOpen(false);
          onChange(localDay(next)===today ? null : localDay(next));
        }}/>}
      {trainingDays?.length>0 && !trainingDays.includes(weekday(date)) ?
        <Text style={styles.note}>{editing?'Existing workouts keep their weekdays. A new plan starts on this date.':'Usually a rest day. Your next session moves here for week one only.'}</Text> : null}
    </View>
  );
}

const styles=StyleSheet.create({
  panel:{backgroundColor:'#19191B',borderRadius:14,padding:14,marginVertical:12},
  title:{fontSize:15,fontWeight:'700',color:'#fff'},
  date:{fontSize:14,color:'#c9c9d1',marginVertical:8},
  row:{flexDirection:'row',gap:6},
  button:{flex:1,justifyContent:'center',alignItems:'center',minHeight:45,borderWidth:1,borderColor:'#424246',borderRadius:9},
  selected:{backgroundColor:'#44211F',borderColor:'#FF5146'},
  label:{fontWeight:'700',fontSize:13,color:'#fff'},
  note:{color:'#d0d0d4',fontSize:13,lineHeight:18,marginTop:10},
});
