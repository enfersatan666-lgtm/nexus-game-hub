import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://irajtqewcqwbqxbhyuiu.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlyYWp0cWV3Y3F3YnF4Ymh5dWl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEyODUzOTIsImV4cCI6MjA4Njg2MTM5Mn0.OMfJKdGH7b2rIzrcSbgAhvRiHBXhoKQro1Mi93p8IWc';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
