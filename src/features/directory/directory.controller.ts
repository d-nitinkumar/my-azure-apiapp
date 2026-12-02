import type { Request, Response } from "express";
import {
  ListDirectoryQueryParams,
  ListDirectoryResponse,
} from "../../contracts";
import type { DirectoryService } from "./directory.service";

export class DirectoryController {
  constructor(private readonly service: DirectoryService) {}

  list = (req: Request, res: Response): void => {
    const query = ListDirectoryQueryParams.parse(req.query);
    res.json(ListDirectoryResponse.parse(this.service.list(query)));
  };
}
