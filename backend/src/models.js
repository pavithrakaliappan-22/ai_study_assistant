const mongoose=require('mongoose');
const User=mongoose.model('User',new mongoose.Schema({name:{type:String,required:true},email:{type:String,unique:true,required:true,lowercase:true},password:{type:String,required:true}},{timestamps:true}));
const Note=mongoose.model('Note',new mongoose.Schema({user:{type:mongoose.Schema.Types.ObjectId,ref:'User',index:true},title:{type:String,required:true},subject:String,content:{type:String,required:true},tags:[String]},{timestamps:true}));
const Quiz=mongoose.model('Quiz',new mongoose.Schema({user:{type:mongoose.Schema.Types.ObjectId,ref:'User'},title:String,subject:String,questions:[{prompt:String,options:[String],correctAnswer:Number,explanation:String}]},{timestamps:true}));
const Attempt=mongoose.model('Attempt',new mongoose.Schema({user:mongoose.Schema.Types.ObjectId,quiz:mongoose.Schema.Types.ObjectId,answers:[Number],score:Number,total:Number},{timestamps:true}));
module.exports={User,Note,Quiz,Attempt};
