import { contextBridge } from 'electron';
import { lucidBridge } from './bridge';

contextBridge.exposeInMainWorld('lucid', lucidBridge);
