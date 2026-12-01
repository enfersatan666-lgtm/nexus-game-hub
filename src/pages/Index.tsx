import { Navigate } from 'react-router-dom';

/** Root entry point: ProtectedRoute sends visitors to /login when they are not authenticated. */
const Index = () => <Navigate to="/channels" replace />;

export default Index;
