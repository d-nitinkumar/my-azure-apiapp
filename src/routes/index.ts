
import { Router, type IRouter } from "express";
import { API_V1_PREFIX } from "../config/api";
import authRouter from "./auth";
import healthRouter from "./health";
import portalRouter from "./portal";

const router: IRouter = Router();

router.use(API_V1_PREFIX, authRouter, healthRouter, portalRouter);

router.use('/', (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to JKCF API',
  });
});

export default router;
